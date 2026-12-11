/** Conector Fuse Admin v1: assinatura, dados mínimos e ações só sobre proprietários. */
import { createHmac } from "node:crypto";
import { setSetting } from "@rebania/saas";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createStaff,
  createTenant,
  createTestEnv,
  createUser,
  sessionClient,
  type Tenant,
  type TestEnv,
} from "./helpers.ts";

const KEY = "chave-de-teste-do-fuse-admin-com-32-caracteres";
let env: TestEnv;
let A: Tenant;
let owner: { id: string; email: string };
let field: { id: string };

function call(
  method: "GET" | "POST",
  path: string,
  opts: { body?: unknown; key?: string; age?: number; app?: TestEnv } = {},
) {
  const raw = opts.body === undefined ? "" : JSON.stringify(opts.body);
  const ts = String(env.clock.now.getTime() - (opts.age ?? 0));
  const signature = createHmac("sha256", opts.key ?? KEY)
    .update(`${ts}\n${method}\n/fuse-admin/v1${path}\n${raw}`)
    .digest("hex");
  return (opts.app ?? env).app.inject({
    method,
    url: `/v1/fuse-admin/v1${path}`,
    headers: {
      "x-fuse-timestamp": ts,
      "x-fuse-signature": signature,
      ...(raw ? { "content-type": "application/json" } : {}),
    },
    ...(raw ? { payload: raw } : {}),
  });
}

const act = (id: string, action: string) =>
  call("POST", `/users/${id}/actions`, {
    body: { action, reason: "pedido do cliente", actor: "equipe@fuse.test" },
  });

beforeAll(async () => {
  env = await createTestEnv({}, { FUSE_ADMIN_KEY: KEY });
  A = await createTenant(env.db);
  owner = await createUser(env.db, A.orgId, "owner");
  field = await createUser(env.db, A.orgId, "field");
});
afterAll(() => env.close());

describe("assinatura", () => {
  it("aceita a válida e recusa ausente, errada, expirada e corpo adulterado", async () => {
    expect((await call("GET", "/health")).json()).toMatchObject({ ok: true, checks: { db: "ok" } });
    expect(
      (await env.app.inject({ method: "GET", url: "/v1/fuse-admin/v1/health" })).statusCode,
    ).toBe(401);
    expect((await call("GET", "/health", { key: "outra" })).statusCode).toBe(401);
    expect((await call("GET", "/health", { age: 301_000 })).statusCode).toBe(401);
    expect((await call("GET", "/health", { age: -301_000 })).statusCode).toBe(401);
    const ts = String(env.clock.now.getTime());
    const path = `/fuse-admin/v1/users/${owner.id}/actions`;
    const res = await env.app.inject({
      method: "POST",
      url: `/v1${path}`,
      headers: {
        "content-type": "application/json",
        "x-fuse-timestamp": ts,
        "x-fuse-signature": createHmac("sha256", KEY)
          .update(`${ts}\nPOST\n${path}\n{}`)
          .digest("hex"),
      },
      payload: '{"action":"block","reason":"teste","actor":"x"}',
    });
    expect(res.statusCode).toBe(401);
  });

  it("sem chave configurada: 404", async () => {
    const off = await createTestEnv();
    expect((await call("GET", "/health", { app: off })).statusCode).toBe(404);
    await off.close();
  });
});

describe("usuários", () => {
  it("lista só proprietários, sem campo sensível", async () => {
    const staff = await createStaff(env.db);
    await env.db.organization.update({ where: { id: A.orgId }, data: { document: "52998224725" } });
    const res = await call("GET", `/users?q=${encodeURIComponent(owner.email)}&status=active`);
    expect(res.statusCode).toBe(200);
    expect(res.json().total).toBe(1);
    expect(Object.keys(res.json().users[0]).sort()).toEqual(
      ["created_at", "email", "id", "name", "phone", "plan", "status"].sort(),
    );
    const all = await call("GET", "/users?per_page=500");
    expect(all.body).not.toMatch(/52998224725|passwordHash|scrypt|argon/);
    for (const id of [field.id, staff.id]) {
      expect(all.body).not.toContain(id);
      expect((await call("GET", `/users/${id}`)).statusCode).toBe(404);
      expect((await act(id, "block")).statusCode).toBe(404);
    }
  });

  it("bloqueia (derruba sessões, audita) e desbloqueia", async () => {
    const s = await sessionClient(env, owner.id);
    expect((await s.get("/v1/auth/me")).statusCode).toBe(200);
    expect((await act(owner.id, "block")).json()).toMatchObject({
      ok: true,
      user: { status: "blocked" },
    });
    expect((await s.get("/v1/auth/me")).statusCode).toBe(401);
    expect(
      await env.db.auditEntry.findFirst({
        where: { entityId: owner.id, action: "support.user_disabled" },
      }),
    ).toMatchObject({ data: { via: "fuse-control", actor: "equipe@fuse.test" } });
    expect((await act(owner.id, "unblock")).json().user.status).toBe("active");
    expect((await act(owner.id, "set_plan")).statusCode).toBe(400);
  });

  it("link de acesso vai por e-mail e nunca na resposta; com e-mail desligado não é emitido", async () => {
    const tokens = () => env.db.passwordResetToken.count({ where: { userId: owner.id } });
    await setSetting(env.db, "mail", { enabled: false }, null);
    expect((await act(owner.id, "reset_access")).statusCode).toBe(409);
    expect(await tokens()).toBe(0);
    await setSetting(
      env.db,
      "mail",
      {
        enabled: true,
        fromEmail: "contato@rebania.test",
        fromName: "Rebania",
      },
      null,
    );
    const res = await act(owner.id, "reset_access");
    expect(res.statusCode).toBe(200);
    expect(res.body).not.toContain("token=");
    expect(await tokens()).toBe(1);
    await setSetting(env.db, "mail", { enabled: false }, null);
  });
});

describe("métricas e assinaturas", () => {
  it("contrato com fatura vencida aparece como past_due", async () => {
    const c = await env.db.contract.create({
      data: {
        organizationId: A.orgId,
        status: "active",
        plan: "Essencial",
        monthlyCents: 19900n,
        startsOn: new Date("2026-01-01"),
      },
    });
    const mine = async () =>
      (await call("GET", "/billing/subscriptions"))
        .json()
        .subscriptions.find((s: { user_id: string }) => s.user_id === owner.id);
    expect(await mine()).toMatchObject({ status: "active", amount_cents: 19900 });
    const invoice = {
      organizationId: A.orgId,
      contractId: c.id,
      description: "Mensalidade",
      amountCents: 19900n,
      dueOn: new Date("2026-09-01"),
    };
    await env.db.invoice.create({ data: invoice });
    expect((await mine()).status).toBe("past_due");
    await env.db.invoice.create({
      data: { ...invoice, status: "paid", paidAt: new Date("2030-01-15") },
    });
    const m = await call("GET", "/metrics/summary?from=2030-01-01&to=2030-02-01");
    expect(m.json()).toMatchObject({ signups: 0, revenue_cents: 19900, currency: "BRL" });
    expect(m.json().paying).toBeGreaterThan(0);
  });
});
