/**
 * Conector Fuse Admin v1 (/v1/fuse-admin/v1): o painel Fuse Control lê contas, métricas e
 * assinaturas e age sobre elas. Toda chamada é assinada com HMAC-SHA256(FUSE_ADMIN_KEY,
 * ts \n MÉTODO \n caminho a partir de /fuse-admin/v1, com query \n corpo cru). Sem a chave,
 * responde 404. Só contas de cliente: a equipe da plataforma e os clientes de demonstração
 * ficam de fora, e nenhum dado da fazenda sai por aqui.
 *
 * Em /internal fica o console da plataforma inteiro (as mesmas rotas de /v1/platform), para o
 * painel operar sem login separado. Só não entram "me" e "mfa", que são da sessão da pessoa.
 */
import { createHmac, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@rebania/db";
import { queueEmail } from "@rebania/saas";
import type { FastifyInstance, FastifyRequest } from "fastify";
import { z } from "zod";
import { audit } from "../lib/audit.ts";
import type { AppContext } from "../lib/context.ts";
import { errorHandler } from "../lib/errors.ts";
import { issuePasswordLink } from "../lib/password-reset.ts";
import { panelStaff } from "../lib/staff.ts";
import { platformRoutes } from "./platform/index.ts";
import { contractTerms, today } from "./platform/shared.ts";

const PREFIX = "/v1";
const WINDOW_MS = 5 * 60_000;
const DAY_MS = 86_400_000;

class FuseError extends Error {
  readonly status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

export const signFuse = (key: string, ts: string, method: string, path: string, body: string) =>
  createHmac("sha256", key).update(`${ts}\n${method}\n${path}\n${body}`).digest("hex");

const ListQuery = z.object({
  q: z.string().trim().max(200).default(""),
  status: z.string().default(""),
  page: z.coerce.number().int().min(1).catch(1),
  per_page: z.coerce.number().int().min(1).catch(50),
});
const Period = z.object({ from: z.coerce.date().optional(), to: z.coerce.date().optional() });
const Action = z.object({
  action: z.string(),
  reason: z.string().trim().min(1).max(300),
  actor: z.string().trim().min(1).max(200),
});
function parse<S extends z.ZodType>(schema: S, input: unknown): z.output<S> {
  const r = schema.safeParse(input ?? {});
  if (!r.success)
    throw new FuseError(400, `Campo inválido: ${r.error.issues[0]?.path.join(".") ?? ""}`);
  return r.data;
}

const include = {
  memberships: {
    where: { revokedAt: null },
    orderBy: { createdAt: "asc" },
    include: {
      organization: {
        include: {
          contracts: {
            where: { status: { in: ["active", "suspended"] } },
            orderBy: { createdAt: "desc" },
            take: 1,
          },
        },
      },
    },
  },
} satisfies Prisma.UserInclude;
type Account = Prisma.UserGetPayload<{ include: typeof include }>;

/** Contas de cliente: fora a equipe e quem só participa de organização de demonstração. */
const CUSTOMER: Prisma.UserWhereInput = {
  platformAdmin: { is: null },
  OR: [
    { memberships: { none: { revokedAt: null } } },
    { memberships: { some: { revokedAt: null, organization: { isDemo: false } } } },
  ],
};

const toUser = (u: Account) => {
  const org = u.memberships[0]?.organization;
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: org?.phone ?? null,
    plan: org?.contracts[0]?.plan ?? null,
    status: u.disabledAt ? "blocked" : "active",
    created_at: u.createdAt.toISOString(),
  };
};

export function fuseAdminRoutes(app: FastifyInstance, ctx: AppContext) {
  const key = ctx.config.fuseAdminKey;
  if (!key) return;
  const { db } = ctx;

  async function find(id: string): Promise<Account> {
    const u = z.uuid().safeParse(id).success
      ? await db.user.findFirst({ where: { id, ...CUSTOMER }, include })
      : null;
    if (!u) throw new FuseError(404, "Usuário não encontrado.");
    return u;
  }

  void app.register(
    async (inst) => {
      const raw = new WeakMap<FastifyRequest, string>();
      /** Assinaturas de ações já aceitas: a mesma ação copiada não roda duas vezes. */
      const used = new Map<string, number>();

      inst.addContentTypeParser("application/json", { parseAs: "string" }, (req, body, done) => {
        raw.set(req, String(body));
        try {
          done(null, body ? JSON.parse(String(body)) : undefined);
        } catch {
          done(new FuseError(400, "JSON inválido."), undefined);
        }
      });
      inst.setErrorHandler((err, req, reply) => {
        if (err instanceof FuseError) return reply.status(err.status).send({ error: err.message });
        const status = (err as { statusCode?: number }).statusCode;
        if (status && status < 500) return reply.status(status).send({ error: "Pedido recusado." });
        req.log.error({ err }, "fuse-admin");
        return reply.status(500).send({ error: "Erro interno." });
      });
      inst.addHook("preHandler", async (req) => {
        // Relógio real, não ctx.now(): é o que o painel usa para assinar.
        const now = Date.now();
        const ts = String(req.headers["x-fuse-timestamp"] ?? "");
        if (!/^\d{13}$/.test(ts) || Math.abs(now - Number(ts)) > WINDOW_MS)
          throw new FuseError(401, "Assinatura expirada ou ausente.");
        const want = signFuse(
          key,
          ts,
          req.method,
          req.url.slice(PREFIX.length),
          raw.get(req) ?? "",
        );
        const got = Buffer.from(String(req.headers["x-fuse-signature"] ?? ""));
        if (got.length !== want.length || !timingSafeEqual(got, Buffer.from(want)))
          throw new FuseError(401, "Assinatura inválida.");
        if (req.method === "GET" || req.method === "HEAD") return;
        for (const [s, until] of used) if (until < now) used.delete(s);
        if (used.has(want)) throw new FuseError(401, "Chamada repetida.");
        used.set(want, Number(ts) + WINDOW_MS);
      });

      inst.get("/capabilities", async () => ({
        version: "1",
        app: "rebania",
        features: ["health", "metrics", "users", "actions", "billing", "super_admin"],
      }));

      inst.get("/health", async () => {
        const ok = await db.$queryRaw`SELECT 1`.then(
          () => true,
          () => false,
        );
        return { ok, version: ctx.config.appVersion, checks: { db: ok ? "ok" : "fail" } };
      });

      inst.get("/metrics/summary", async (req) => {
        const q = parse(Period, req.query);
        const to = q.to ?? ctx.now();
        const from = q.from ?? new Date(to.getTime() - 30 * DAY_MS);
        const active = async (days: number) =>
          (
            await db.authSession.findMany({
              where: {
                lastUsedAt: { gte: new Date(to.getTime() - days * DAY_MS), lte: to },
                user: CUSTOMER,
              },
              distinct: ["userId"],
              select: { userId: true },
            })
          ).length;
        const real = { organization: { isDemo: false } };
        const [signups, daily, monthly, paying, revenue] = await Promise.all([
          db.user.count({ where: { ...CUSTOMER, createdAt: { gte: from, lte: to } } }),
          active(1),
          active(30),
          db.contract.findMany({
            where: { status: "active", monthlyCents: { gt: 0 }, ...real },
            distinct: ["organizationId"],
            select: { organizationId: true },
          }),
          db.invoice.aggregate({
            _sum: { amountCents: true },
            where: { status: "paid", paidAt: { gte: from, lte: to }, ...real },
          }),
        ]);
        return {
          signups,
          active_daily: daily,
          active_monthly: monthly,
          paying: paying.length,
          revenue_cents: Number(revenue._sum.amountCents ?? 0),
          currency: "BRL",
        };
      });

      inst.get("/users", async (req) => {
        const { q, status, page, per_page } = parse(ListQuery, req.query);
        if (status && status !== "active" && status !== "blocked")
          return { total: 0, page, users: [] };
        const take = Math.min(per_page, 200);
        const like = { contains: q, mode: "insensitive" as const };
        const where: Prisma.UserWhereInput = {
          AND: [
            CUSTOMER,
            q
              ? {
                  OR: [
                    { name: like },
                    { email: like },
                    { memberships: { some: { revokedAt: null, organization: { name: like } } } },
                  ],
                }
              : {},
            status === "blocked"
              ? { disabledAt: { not: null } }
              : status === "active"
                ? { disabledAt: null }
                : {},
          ],
        };
        const [total, rows] = await Promise.all([
          db.user.count({ where }),
          db.user.findMany({
            where,
            include,
            orderBy: [{ createdAt: "desc" }, { id: "asc" }],
            skip: (page - 1) * take,
            take,
          }),
        ]);
        return { total, page, users: rows.map(toUser) };
      });

      inst.get<{ Params: { id: string } }>("/users/:id", async (req) => {
        const u = await find(req.params.id);
        return {
          user: toUser(u),
          extra: {
            clientes: u.memberships.map((m) => ({
              nome: m.organization.name,
              papel: m.role,
              etapa: m.organization.stage,
              acesso: m.organization.accessMode,
            })),
          },
        };
      });

      inst.post<{ Params: { id: string } }>("/users/:id/actions", async (req) => {
        const b = parse(Action, req.body);
        const u = await find(req.params.id);
        const orgIds = u.memberships.map((m) => m.organizationId);
        const log = async (action: string, extra: Record<string, boolean> = {}) => {
          for (const organizationId of orgIds.length ? orgIds : [null])
            await audit(db, {
              organizationId,
              action,
              entityType: "user",
              entityId: u.id,
              data: { reason: b.reason, via: "fuse-control", by: b.actor, ...extra },
            });
        };

        if (b.action === "block") {
          if (!u.disabledAt) {
            await db.$transaction([
              db.user.update({ where: { id: u.id }, data: { disabledAt: ctx.now() } }),
              db.authSession.updateMany({
                where: { userId: u.id, revokedAt: null },
                data: { revokedAt: ctx.now(), revokedReason: "user_disabled" },
              }),
            ]);
            await log("support.user_disabled");
          }
        } else if (b.action === "unblock") {
          if (u.disabledAt) {
            await db.user.update({ where: { id: u.id }, data: { disabledAt: null } });
            await log("support.user_enabled");
          }
        } else if (b.action === "reset_access") {
          if (u.disabledAt) throw new FuseError(400, "Usuário desativado.");
          const emailId = await queueEmail(db, {
            to: u.email,
            template: "password_reset",
            baseUrl: ctx.config.webBaseUrl,
            organizationId: orgIds[0] ?? null,
            data: {
              name: u.name,
              url: await issuePasswordLink(ctx, u.id, null),
              requestedByStaff: true,
            },
          });
          const m = emailId ? await db.emailMessage.findUnique({ where: { id: emailId } }) : null;
          const emailQueued = m?.status === "queued";
          await log("support.password_link", { emailQueued });
          if (!emailQueued) throw new FuseError(400, "O envio de e-mail não está configurado.");
        } else throw new FuseError(400, "Ação não suportada neste app.");

        return { ok: true, user: toUser(await find(u.id)) };
      });

      inst.get<{ Querystring: { status?: string } }>("/billing/subscriptions", async (req) => {
        const t = today(ctx);
        const rows = await db.contract.findMany({
          where: { status: { not: "draft" }, organization: { isDemo: false } },
          include: {
            amendments: true,
            organization: {
              select: {
                memberships: {
                  where: { role: "owner", revokedAt: null },
                  orderBy: { createdAt: "asc" },
                  take: 1,
                  select: { userId: true },
                },
                invoices: {
                  where: { status: { in: ["pending", "failed"] } },
                  orderBy: { dueOn: "asc" },
                  take: 1,
                  select: { dueOn: true },
                },
              },
            },
          },
          orderBy: { createdAt: "desc" },
          take: 1000,
        });
        const subscriptions = rows
          .flatMap((c) => {
            const owner = c.organization.memberships[0];
            const amount = contractTerms(c, t).monthlyCents;
            if (!owner || !amount) return [];
            const due = c.organization.invoices[0]?.dueOn ?? null;
            const late = due !== null && due.toISOString().slice(0, 10) < t;
            return [
              {
                user_id: owner.userId,
                plan: c.plan,
                status:
                  c.status === "ended"
                    ? "canceled"
                    : late || c.status === "suspended"
                      ? "past_due"
                      : "active",
                amount_cents: amount,
                currency: "BRL",
                interval: "month",
                current_period_end: due?.toISOString() ?? null,
              },
            ];
          })
          .filter((s) => !req.query.status || s.status === req.query.status);
        return { subscriptions };
      });

      void inst.register(
        async (panel) => {
          panel.setErrorHandler((err, req, reply) =>
            err instanceof FuseError
              ? reply.status(err.status).send({ error: err.message })
              : errorHandler(err as Error, req, reply),
          );
          // Roda depois da assinatura (hook do plugin de fora).
          panel.addHook("preHandler", async (req) => {
            const route = req.routeOptions.url?.split("/internal")[1] ?? "";
            if (/^\/v1\/platform\/(me|mfa)(\/|$)/.test(route))
              throw new FuseError(404, "Recurso não encontrado.");
            const admin = await db.platformAdmin.findFirst({
              where: { role: "admin", user: { disabledAt: null } },
              orderBy: { grantedAt: "asc" },
              select: { userId: true, role: true },
            });
            if (!admin) throw new FuseError(503, "Nenhum administrador ativo no app.");
            panelStaff.set(req, { userId: admin.userId, sessionId: "", role: admin.role });
            if (req.method !== "GET")
              req.log.info(
                { actor: String(req.headers["x-fuse-actor"] ?? ""), route },
                "ação pelo painel Fuse Control",
              );
          });
          platformRoutes(panel, ctx);
        },
        { prefix: "/internal" },
      );
    },
    { prefix: `${PREFIX}/fuse-admin/v1` },
  );
}
