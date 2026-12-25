/** Conector do painel Fuse Control: assinatura, dados mínimos, ações e cobrança. */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { signFuse } from "../src/modules/fuse-admin.ts";
import { createStaff, createTenant, createTestEnv, createUser, type TestEnv } from "./helpers.ts";

const KEY = "ab".repeat(32);
const BASE = "/fuse-admin/v1";
let env: TestEnv;
let orgId = "";
let owner: { id: string; email: string };
let seq = 0;

const call = (
  method: "GET" | "POST" | "PATCH" | "PUT",
  path: string,
  body?: object,
  o: { key?: string; ts?: string } = {},
) => {
  const raw = body ? JSON.stringify(body) : "";
  const ts = o.ts ?? String(Date.now() + seq++);
  return env.app.inject({
    method,
    url: `/v1${BASE}${path}`,
    headers: {
      "x-fuse-timestamp": ts,
      "x-fuse-signature": signFuse(o.key ?? KEY, ts, method, BASE + path, raw),
      ...(raw ? { "content-type": "application/json" } : {}),
    },
    ...(raw ? { payload: raw } : {}),
  });
};
const act = (action: string, extra: object = {}) =>
  call("POST", `/users/${owner.id}/actions`, {
    action,
    reason: "teste",
    actor: "dono@fuse",
    ...extra,
  });

beforeAll(async () => {
  env = await createTestEnv({}, { FUSE_ADMIN_KEY: KEY });
  orgId = (await createTenant(env.db)).orgId;
  owner = await createUser(env.db, orgId, "owner");
});
afterAll(() => env.close());

describe("fuse-admin", () => {
  it("sem chave configurada as rotas não existem", async () => {
    const off = await createTestEnv();
    expect(
      (await off.app.inject({ method: "GET", url: `/v1${BASE}/capabilities` })).statusCode,
    ).toBe(404);
    await off.close();
  });

  it("recusa sem assinatura, com chave errada, fora do horário e ação repetida", async () => {
    expect((await env.app.inject({ method: "GET", url: `/v1${BASE}/users` })).statusCode).toBe(401);
    expect((await call("GET", "/users", undefined, { key: "cd".repeat(32) })).statusCode).toBe(401);
    const old = String(Date.now() - 6 * 60_000);
    expect((await call("GET", "/users", undefined, { ts: old })).statusCode).toBe(401);
    const ts = String(Date.now() + 5000);
    const body = { action: "unblock", reason: "x", actor: "y" };
    const path = `/users/${owner.id}/actions`;
    expect((await call("POST", path, body, { ts })).statusCode).toBe(200);
    expect((await call("POST", path, body, { ts })).statusCode).toBe(401);
  });

  it("capacidades, saúde e métricas", async () => {
    expect((await call("GET", "/capabilities")).json()).toMatchObject({ app: "rebania" });
    expect((await call("GET", "/health")).json()).toMatchObject({ ok: true });
    expect((await call("GET", "/metrics/summary")).json()).toMatchObject({ currency: "BRL" });
  });

  it("lista só contas de cliente, sem senha; equipe e demonstração ficam de fora", async () => {
    const res = (await call("GET", `/users?q=${encodeURIComponent(owner.email)}`)).json();
    expect(res.total).toBe(1);
    expect(res.users[0]).toMatchObject({ id: owner.id, status: "active" });
    expect(JSON.stringify(res)).not.toMatch(/password/i);
    const staff = await createStaff(env.db);
    expect((await call("GET", `/users/${staff.id}`)).statusCode).toBe(404);
    const demo = await createTenant(env.db);
    await env.db.organization.update({ where: { id: demo.orgId }, data: { isDemo: true } });
    const demoUser = await createUser(env.db, demo.orgId, "owner");
    expect((await call("GET", `/users/${demoUser.id}`)).statusCode).toBe(404);
  });

  it("bloqueia (encerrando sessões), desbloqueia e audita", async () => {
    await env.db.authSession.create({
      data: {
        userId: owner.id,
        channel: "mobile",
        accessHash: `h-${owner.id}`,
        accessExpiresAt: new Date(env.clock.now.getTime() + 3600_000),
      },
    });
    expect((await act("block")).json().user.status).toBe("blocked");
    expect(await env.db.authSession.count({ where: { userId: owner.id, revokedAt: null } })).toBe(
      0,
    );
    expect((await act("unblock")).json().user.status).toBe("active");
    const log = await env.db.auditEntry.findFirstOrThrow({
      where: { entityId: owner.id, action: "support.user_disabled" },
    });
    expect(log.data).toMatchObject({ via: "fuse-control", by: "dono@fuse", reason: "teste" });
    expect((await act("set_plan", { plan: "x" })).statusCode).toBe(400);
    expect((await act("block", { reason: "" })).statusCode).toBe(400);
  });

  it("contrato com fatura vencida aparece como pagamento atrasado", async () => {
    await env.db.contract.create({
      data: {
        organizationId: orgId,
        status: "active",
        plan: "Profissional",
        monthlyCents: 49_900n,
        startsOn: new Date("2026-01-01"),
      },
    });
    await env.db.invoice.create({
      data: {
        organizationId: orgId,
        description: "Mensalidade",
        amountCents: 49_900n,
        dueOn: new Date("2026-09-10"),
      },
    });
    const subs = (await call("GET", "/billing/subscriptions?status=past_due")).json()
      .subscriptions as { user_id: string }[];
    expect(subs.find((s) => s.user_id === owner.id)).toMatchObject({
      amount_cents: 49_900,
      plan: "Profissional",
    });
  });

  it("console completo pelo painel: age como administrador, só com assinatura", async () => {
    const root = "/internal/v1/platform";
    const url = `/v1${BASE}${root}/overview`;
    expect((await env.app.inject({ method: "GET", url })).statusCode).toBe(401);

    // Sem administrador ativo não há em nome de quem agir.
    const admins = await env.db.platformAdmin.findMany({ select: { userId: true } });
    const ids = admins.map((a) => a.userId);
    await env.db.user.updateMany({
      where: { id: { in: ids } },
      data: { disabledAt: new Date() },
    });
    expect((await call("GET", `${root}/overview`)).statusCode).toBe(503);

    const staff = await createStaff(env.db);
    for (const path of ["overview", "customers", "finance", "ops", "team", "settings", "audit"])
      expect((await call("GET", `${root}/${path}`)).statusCode, path).toBe(200);
    expect((await call("PATCH", `${root}/customers/${orgId}`, { city: "Lins" })).statusCode).toBe(
      200,
    );
    const log = await env.db.auditEntry.findFirstOrThrow({
      where: { organizationId: orgId, action: "customer.update" },
    });
    expect(log.actorUserId).toBe(staff.id);
    expect((await call("PATCH", `${root}/customers/${orgId}`, { name: "x" })).statusCode).toBe(400);

    // Sessão e verificação em duas etapas são da pessoa, não do painel.
    expect((await call("GET", `${root}/me`)).statusCode).toBe(404);
    expect((await call("POST", `${root}/mfa/setup`, {})).statusCode).toBe(404);
    // O console de sempre continua exigindo login.
    const old = await env.app.inject({ method: "GET", url: "/v1/platform/overview" });
    expect(old.statusCode).toBe(401);
  });
});
