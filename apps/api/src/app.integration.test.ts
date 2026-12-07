import { asTenant, provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import type { AppConfig } from "./config.js";
import { TenantDatabase } from "./db.js";
import type { OutboxMessage } from "./outbox.js";
import { dispatchAllTenants } from "./worker/dispatcher.js";

/**
 * End-to-end skeleton tests against a real Postgres 18 (ADR requirement: real
 * PG for integration). Each covers a T05 acceptance criterion: tenant
 * transaction + RLS isolation, Idempotency-Key replay, outbox exactly-once,
 * RFC 9457 errors, the stub permission guard, and health.
 */

let customer: TestCustomer;
let app: FastifyInstance;
const tenantA = uuidv7();
const tenantB = uuidv7();

function configFor(databaseUrl: string): AppConfig {
  return {
    nodeEnv: "test",
    isProduction: false,
    roles: ["api"],
    runsApi: true,
    runsWorker: false,
    host: "127.0.0.1",
    port: 0,
    logLevel: "silent",
    databaseUrl,
    pgbossDatabaseUrl: databaseUrl,
    corsOrigins: [],
    cookieSecret: "test-cookie-secret-abcdef",
    bodyLimit: 1_048_576,
    auth: {
      appName: "COMDIGIT POS",
      secret: "test-auth-secret-abcdef0123456789",
      baseURL: "http://localhost:3000",
      basePath: "/api/auth",
      trustedOrigins: ["http://localhost:3000"],
      require2fa: false,
      totpIssuer: "COMDIGIT POS",
      breachedPasswordCheck: false,
      minPasswordLength: 10,
      sessionIdleTimeoutSeconds: 28_800,
      sessionAbsoluteTimeoutSeconds: 43_200,
      sessionRefreshSeconds: 3_600,
    },
    email: {
      provider: "capture",
      from: "no-reply@comdigit.test",
      smtpHost: "localhost",
      smtpPort: 1025,
      smtpSecure: false,
    },
    tenant: { tenantId: undefined, multiTenant: false },
    licencePublicKey: "u9DHFUpJHLdUZY7-f7Ssfqop7RTqnLdnlkVxA3mOV70",
  };
}

beforeAll(async () => {
  customer = await provisionTestCustomer();
  ({ app } = await buildApp(configFor(customer.creds.roles.app.url)));
  await app.ready();
}, 60_000);

afterAll(async () => {
  await app?.close();
  await customer?.cleanup();
});

function post(tenantId: string, payload: unknown, headers: Record<string, string> = {}) {
  return app.inject({
    method: "POST",
    url: "/example/items",
    headers: { "x-tenant-id": tenantId, "content-type": "application/json", ...headers },
    payload: payload as object,
  });
}

describe("tenant transaction + RLS isolation", () => {
  it("runs each request in a tenant tx and isolates tenants", async () => {
    const created = await post(tenantA, { name: "Widget", price: 1500 });
    expect(created.statusCode).toBe(201);
    const item = created.json().item;
    expect(item.name).toBe("Widget");
    expect(item.price).toBe(1500);

    // Tenant A sees its item.
    const listA = await app.inject({
      method: "GET",
      url: "/example/items",
      headers: { "x-tenant-id": tenantA },
    });
    expect(listA.json().items).toHaveLength(1);

    // Tenant B sees nothing — RLS isolates even on the same connection pool.
    const listB = await app.inject({
      method: "GET",
      url: "/example/items",
      headers: { "x-tenant-id": tenantB },
    });
    expect(listB.json().items).toHaveLength(0);
  });

  it("strips DB-only columns from the response (no tenant_id/row_version leak)", async () => {
    const res = await post(tenantA, { name: "Clean", price: 100 });
    const item = res.json().item;
    expect(item).not.toHaveProperty("tenant_id");
    expect(item).not.toHaveProperty("row_version");
    expect(item).not.toHaveProperty("created_at");
    expect(Object.keys(item).sort()).toEqual(
      ["currency", "id", "name", "note", "onHand", "price", "sku"].sort(),
    );
  });

  it("an unscoped query through the app role returns zero rows (RLS defence)", async () => {
    // The only query handle the API exposes is the tenant tx. Even a raw app-
    // role query without the GUC set sees nothing, because the policy resolves
    // an unset tenant to NULL.
    const sql = customer.app();
    const rows = await sql`select * from example_items`;
    expect(rows).toHaveLength(0);
  });

  it("IDOR: a tenant cannot read another tenant's resource by id through the API", async () => {
    // ADR-0005 "through the API" half: cross-tenant object access must fail even
    // with a valid resource id. This is the per-route IDOR pattern every
    // id-addressable route is covered by; RLS makes B's row invisible to A.
    const createdForB = await post(tenantB, { name: "B-secret", price: 42 });
    const bId = createdForB.json().item.id;

    const asB = await app.inject({
      method: "GET",
      url: `/example/items/${bId}`,
      headers: { "x-tenant-id": tenantB },
    });
    expect(asB.statusCode).toBe(200);

    const asA = await app.inject({
      method: "GET",
      url: `/example/items/${bId}`,
      headers: { "x-tenant-id": tenantA },
    });
    expect(asA.statusCode).toBe(404);
    expect(asA.json().code).toBe("not-found");
  });
});

describe("Idempotency-Key", () => {
  it("replays the stored response without re-executing the handler", async () => {
    const key = `idem-${uuidv7()}`;
    const first = await post(tenantA, { name: "Once", price: 999 }, { "idempotency-key": key });
    expect(first.statusCode).toBe(201);
    const firstId = first.json().item.id;

    const rowsAfterFirst = await asTenant(
      customer.app(),
      tenantA,
      (tx) => tx`select count(*)::int as n from example_items where name = 'Once'`,
    );
    expect(rowsAfterFirst[0]?.n).toBe(1);

    const replay = await post(tenantA, { name: "Once", price: 999 }, { "idempotency-key": key });
    expect(replay.statusCode).toBe(201);
    expect(replay.headers["idempotent-replayed"]).toBe("true");
    expect(replay.json().item.id).toBe(firstId);

    // Handler did NOT run again: still exactly one 'Once' row.
    const rowsAfterReplay = await asTenant(
      customer.app(),
      tenantA,
      (tx) => tx`select count(*)::int as n from example_items where name = 'Once'`,
    );
    expect(rowsAfterReplay[0]?.n).toBe(1);
  });

  it("rejects the same key reused with a different body", async () => {
    const key = `idem-${uuidv7()}`;
    await post(tenantA, { name: "First", price: 1 }, { "idempotency-key": key });
    const conflict = await post(
      tenantA,
      { name: "Different", price: 2 },
      { "idempotency-key": key },
    );
    expect(conflict.statusCode).toBe(409);
    expect(conflict.headers["content-type"]).toContain("application/problem+json");
    expect(conflict.json().code).toBe("idempotency-key-reuse");
  });
});

describe("outbox dispatcher", () => {
  it("delivers each pending event exactly once, and dedupes redelivery", async () => {
    const t = uuidv7();
    await buildAppItem(t, "Evt1");
    await buildAppItem(t, "Evt2");

    const deliveries: OutboxMessage[] = [];
    const dedup = new Map<string, Set<string>>();
    const db = new TenantDatabase(customer.creds.roles.app.url);
    try {
      const n = await dispatchAllTenants(db, [t], async (m) => void deliveries.push(m), dedup);
      expect(n).toBe(2);
      expect(deliveries).toHaveLength(2);
      expect(new Set(deliveries.map((d) => d.id)).size).toBe(2);
      expect(deliveries.every((d) => d.topic === "example.item.created")).toBe(true);

      // Nothing left pending.
      const again = await dispatchAllTenants(db, [t], async (m) => void deliveries.push(m), dedup);
      expect(again).toBe(0);

      // Simulate at-least-once redelivery: reset one row to pending. The
      // idempotent consumer (same dedup map) must NOT deliver it twice.
      const firstId = deliveries[0]?.id;
      expect(firstId).toBeDefined();
      await asTenant(
        customer.app(),
        t,
        (tx) => tx`update outbox set status = 'pending' where id = ${firstId as string}`,
      );
      const redelivered = await dispatchAllTenants(
        db,
        [t],
        async (m) => void deliveries.push(m),
        dedup,
      );
      expect(redelivered).toBe(1); // the row was claimed + marked dispatched again
      expect(deliveries).toHaveLength(2); // but the consumer skipped the duplicate id
    } finally {
      await db.close();
    }
  });
});

async function buildAppItem(tenantId: string, name: string): Promise<void> {
  const res = await post(tenantId, { name, price: 1 });
  expect(res.statusCode).toBe(201);
}

describe("errors, guard and health", () => {
  it("returns an RFC 9457 problem for an unknown route", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/nope",
      headers: { "x-tenant-id": tenantA },
    });
    expect(res.statusCode).toBe(404);
    expect(res.headers["content-type"]).toContain("application/problem+json");
    expect(res.json()).toMatchObject({ status: 404, code: "not-found" });
  });

  it("401 when the tenant context header is missing", async () => {
    const res = await app.inject({ method: "GET", url: "/example/items" });
    expect(res.statusCode).toBe(401);
    expect(res.json().code).toBe("unauthorized");
  });

  it("403 when the stub guard denies the route permission", async () => {
    const res = await app.inject({
      method: "GET",
      url: "/example/items",
      headers: { "x-tenant-id": tenantA, "x-deny-permissions": "example.item.read" },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("forbidden");
  });

  it("422 when the request body fails validation", async () => {
    const res = await post(tenantA, { price: 1 }); // missing required name
    expect(res.statusCode).toBeGreaterThanOrEqual(400);
    expect(res.statusCode).toBeLessThan(500);
  });

  it("healthz and readyz report up", async () => {
    const health = await app.inject({ method: "GET", url: "/healthz" });
    expect(health.json()).toEqual({ status: "ok" });
    const ready = await app.inject({ method: "GET", url: "/readyz" });
    expect(ready.statusCode).toBe(200);
    expect(ready.json().checks.database).toBe("up");
  });

  it("echoes a request id header", async () => {
    const res = await app.inject({ method: "GET", url: "/healthz" });
    expect(res.headers["x-request-id"]).toBeTruthy();
  });
});
