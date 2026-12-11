import { createHmac, timingSafeEqual } from "node:crypto";
import type { Prisma } from "@rebania/db";
import { queueEmail } from "@rebania/saas";
import type { FastifyError, FastifyInstance, FastifyRequest } from "fastify";
import { z, ZodError } from "zod";
import { audit } from "../lib/audit.ts";
import type { AppContext } from "../lib/context.ts";
import { civilToDate } from "../lib/dates.ts";
import { HttpError, notFound } from "../lib/errors.ts";
import { issuePasswordLink } from "../lib/password-reset.ts";
import { contractTerms, today } from "./platform/shared.ts";

const PREFIX = "/v1/fuse-admin/v1";
const WINDOW_MS = 5 * 60_000;
const DAY_MS = 86_400_000;

const real = { isDemo: false };
const liveOwner = {
  role: "owner",
  revokedAt: null,
  organization: real,
} satisfies Prisma.MembershipWhereInput;
/** "Usuário" do painel = proprietário de cliente. Equipe Rebania e funcionários ficam de fora. */
const isOwner = {
  platformAdmin: null,
  memberships: { some: liveOwner },
} satisfies Prisma.UserWhereInput;

const ownerSelect = {
  id: true,
  name: true,
  email: true,
  createdAt: true,
  disabledAt: true,
  memberships: {
    where: liveOwner,
    orderBy: { createdAt: "asc" },
    select: {
      organizationId: true,
      organization: {
        select: {
          name: true,
          phone: true,
          contracts: {
            where: { status: { in: ["active", "suspended"] } },
            orderBy: { createdAt: "desc" },
            take: 1,
            select: { plan: true },
          },
        },
      },
    },
  },
} satisfies Prisma.UserSelect;
type Owner = Prisma.UserGetPayload<{ select: typeof ownerSelect }>;

function serializeOwner(u: Owner) {
  const orgs = u.memberships.map((m) => m.organization);
  return {
    id: u.id,
    name: u.name,
    email: u.email,
    phone: orgs.find((o) => o.phone)?.phone ?? null,
    plan: orgs.flatMap((o) => o.contracts)[0]?.plan ?? null,
    status: u.disabledAt ? "blocked" : "active",
    created_at: u.createdAt.toISOString(),
  };
}

/**
 * Conector Fuse Admin v1 (super painel Fuse Control). Cada chamada vem assinada: HMAC-SHA256 de
 * "timestamp\nMÉTODO\ncaminho\ncorpo", com o caminho a partir de /fuse-admin/v1. Sem
 * FUSE_ADMIN_KEY as rotas não existem (404).
 */
export function fuseAdminRoutes(app: FastifyInstance, ctx: AppContext) {
  const { db, config } = ctx;
  const key = config.fuseAdminKey;
  if (!key) return;
  const rawBodies = new WeakMap<FastifyRequest, string>();

  async function owner(id: string) {
    const u = z.uuid().safeParse(id).success
      ? await db.user.findFirst({ where: { id, ...isOwner }, select: ownerSelect })
      : null;
    if (!u) throw notFound("Usuário");
    return u;
  }

  void app.register(
    async (child) => {
      child.addContentTypeParser("application/json", { parseAs: "string" }, (req, body, done) => {
        rawBodies.set(req, body as string);
        try {
          done(null, JSON.parse(body as string));
        } catch {
          done(new HttpError(400, "invalid_json", "JSON inválido."), undefined);
        }
      });

      child.setErrorHandler((err: FastifyError | Error, req, reply) => {
        if (err instanceof HttpError) return reply.status(err.status).send({ error: err.message });
        if (err instanceof ZodError)
          return reply.status(400).send({ error: "Confira os campos informados." });
        const status = (err as FastifyError).statusCode ?? 500;
        if (status < 500) return reply.status(status).send({ error: "Requisição inválida." });
        req.log.error({ err }, "fuse-admin: erro não tratado");
        return reply.status(500).send({ error: "Erro inesperado." });
      });

      child.addHook("preHandler", async (req) => {
        const ts = String(req.headers["x-fuse-timestamp"] ?? "");
        const got = Buffer.from(String(req.headers["x-fuse-signature"] ?? ""));
        const path = req.url.slice("/v1".length);
        const expected = Buffer.from(
          createHmac("sha256", key)
            .update(`${ts}\n${req.method}\n${path}\n${rawBodies.get(req) ?? ""}`)
            .digest("hex"),
        );
        if (
          !/^\d{13}$/.test(ts) ||
          Math.abs(ctx.now().getTime() - Number(ts)) > WINDOW_MS ||
          got.length !== expected.length ||
          !timingSafeEqual(got, expected)
        )
          throw new HttpError(401, "unauthorized", "Assinatura inválida.");
      });

      child.get("/capabilities", async () => ({
        version: "1",
        app: "rebania",
        features: ["health", "metrics", "users", "actions", "billing"],
      }));

      child.get("/health", async () => {
        const ok = await db.$queryRaw`SELECT 1`.then(
          () => true,
          () => false,
        );
        return { ok, version: config.appVersion, checks: { db: ok ? "ok" : "fail" } };
      });

      child.get("/metrics/summary", async (req) => {
        const now = ctx.now();
        const q = z
          .object({ from: z.coerce.date(), to: z.coerce.date() })
          .partial()
          .parse(req.query);
        const range = { gte: q.from ?? new Date(now.getTime() - 30 * DAY_MS), lte: q.to ?? now };
        const activeSince = async (days: number) =>
          (
            await db.authSession.findMany({
              where: {
                lastUsedAt: { gte: new Date(now.getTime() - days * DAY_MS) },
                user: {
                  platformAdmin: null,
                  memberships: { some: { revokedAt: null, organization: real } },
                },
              },
              distinct: ["userId"],
              select: { userId: true },
            })
          ).length;
        const [signups, active_daily, active_monthly, paying, paid] = await Promise.all([
          db.user.count({ where: { ...isOwner, createdAt: range } }),
          activeSince(1),
          activeSince(30),
          db.organization.count({
            where: { ...real, contracts: { some: { status: "active", monthlyCents: { gt: 0 } } } },
          }),
          db.invoice.aggregate({
            where: { status: "paid", paidAt: range, organization: real },
            _sum: { amountCents: true },
          }),
        ]);
        return {
          signups,
          active_daily,
          active_monthly,
          paying,
          revenue_cents: Number(paid._sum.amountCents ?? 0),
          currency: "BRL",
        };
      });

      child.get("/users", async (req) => {
        const q = z
          .object({
            q: z.string().trim().max(120).optional(),
            status: z.enum(["active", "pending", "blocked", ""]).optional(),
            page: z.coerce.number().int().min(1).max(100_000).default(1),
            per_page: z.coerce
              .number()
              .int()
              .min(1)
              .default(50)
              .transform((n) => Math.min(n, 200)),
          })
          .parse(req.query);
        // Não há cadastro pendente: o proprietário entra por convite.
        if (q.status === "pending") return { total: 0, page: q.page, users: [] };
        const where: Prisma.UserWhereInput = {
          ...isOwner,
          ...(q.status ? { disabledAt: q.status === "blocked" ? { not: null } : null } : {}),
          ...(q.q
            ? {
                OR: [
                  { name: { contains: q.q, mode: "insensitive" } },
                  { email: { contains: q.q, mode: "insensitive" } },
                ],
              }
            : {}),
        };
        const [total, users] = await Promise.all([
          db.user.count({ where }),
          db.user.findMany({
            where,
            select: ownerSelect,
            orderBy: [{ createdAt: "desc" }, { id: "asc" }],
            skip: (q.page - 1) * q.per_page,
            take: q.per_page,
          }),
        ]);
        return { total, page: q.page, users: users.map(serializeOwner) };
      });

      child.get<{ Params: { id: string } }>("/users/:id", async (req) => {
        const u = await owner(req.params.id);
        return {
          user: serializeOwner(u),
          extra: { organizations: u.memberships.map((m) => m.organization.name) },
        };
      });

      child.post<{ Params: { id: string } }>("/users/:id/actions", async (req) => {
        const { action, reason, actor } = z
          .object({
            action: z.enum(["block", "unblock", "reset_access"]),
            reason: z.string().trim().min(3).max(300),
            actor: z.string().trim().min(1).max(254),
          })
          .parse(req.body);
        const u = await owner(req.params.id);
        await db.$transaction(async (tx) => {
          if (action === "block") {
            await tx.user.updateMany({
              where: { id: u.id, disabledAt: null },
              data: { disabledAt: ctx.now() },
            });
            await tx.authSession.updateMany({
              where: { userId: u.id, revokedAt: null },
              data: { revokedAt: ctx.now(), revokedReason: "user_disabled" },
            });
          } else if (action === "unblock") {
            await tx.user.update({ where: { id: u.id }, data: { disabledAt: null } });
          } else {
            if (u.disabledAt) throw new HttpError(409, "user_disabled", "Usuário desativado.");
            const url = await issuePasswordLink({ ...ctx, db: tx as typeof db }, u.id, null);
            const emailId = await queueEmail(tx, {
              to: u.email,
              template: "password_reset",
              baseUrl: config.webBaseUrl,
              organizationId: u.memberships[0]?.organizationId ?? null,
              data: { name: u.name, url, requestedByStaff: true },
            });
            const mail = emailId
              ? await tx.emailMessage.findUnique({ where: { id: emailId } })
              : null;
            // O link nunca volta na resposta: sem e-mail configurado, nada é emitido.
            if (mail?.status !== "queued")
              throw new HttpError(409, "mail_disabled", "Envio de e-mail desligado no console.");
          }
          for (const m of u.memberships)
            await audit(tx, {
              organizationId: m.organizationId,
              action: {
                block: "support.user_disabled",
                unblock: "support.user_enabled",
                reset_access: "support.password_link",
              }[action],
              entityType: "user",
              entityId: u.id,
              data: { reason, actor, via: "fuse-control" },
            });
        });
        return { ok: true, user: serializeOwner(await owner(u.id)) };
      });

      child.get("/billing/subscriptions", async (req) => {
        const { status } = z
          .object({ status: z.enum(["active", "past_due", "canceled", "trialing", ""]).optional() })
          .parse(req.query);
        const t = today(ctx);
        // shortcut: até 1000 contratos por resposta, paginar se a carteira passar disso.
        const contracts = await db.contract.findMany({
          where: { status: { not: "draft" }, organization: real },
          orderBy: { createdAt: "desc" },
          take: 1000,
          include: {
            amendments: true,
            invoices: {
              where: { status: { in: ["pending", "failed"] }, dueOn: { lt: civilToDate(t) } },
              take: 1,
              select: { id: true },
            },
            organization: {
              select: {
                memberships: {
                  where: { ...liveOwner, user: { platformAdmin: null } },
                  orderBy: { createdAt: "asc" },
                  take: 1,
                  select: { userId: true },
                },
              },
            },
          },
        });
        const subscriptions = contracts.flatMap((c) => {
          const userId = c.organization.memberships[0]?.userId;
          if (!userId) return []; // proprietário ainda não aceitou o convite
          return [
            {
              user_id: userId,
              plan: c.plan,
              status:
                c.status === "ended"
                  ? "canceled"
                  : c.status === "suspended" || c.invoices.length
                    ? "past_due"
                    : "active",
              amount_cents: contractTerms(c, t).monthlyCents ?? 0,
              currency: "BRL",
              interval: "month",
              current_period_end: c.endsOn?.toISOString() ?? null,
            },
          ];
        });
        return { subscriptions: subscriptions.filter((s) => !status || s.status === status) };
      });
    },
    { prefix: PREFIX },
  );
}
