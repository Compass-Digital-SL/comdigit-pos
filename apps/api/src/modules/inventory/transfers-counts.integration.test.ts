import { generateKeyPairSync } from "node:crypto";
import { type Sql, seedDemoTenant } from "@comdigit/db";
import { provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import { type LicencePayload, signLicence } from "@comdigit/modules";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AppConfig } from "../../config.js";
import { TenantDatabase } from "../../db.js";
import type { RouteContext } from "../../registry/define-route.js";
import { headerIdentity } from "../../test-support.js";
import { _clearSettingsCaches } from "../settings/service.js";

/**
 * T19 acceptance against a real database: a transfer never loses stock (out +
 * in-transit + in balance), a partial receipt records a discrepancy and requires a
 * reason, expired batches are blocked from dispatch; a stock-take freezes a snapshot,
 * merges multiple counters, and approval posts count_variance movements and an audit
 * entry — with sales during the count handled via the snapshot. Variance approval
 * needs its own permission. The pure balance/variance arithmetic is property-tested
 * in @comdigit/core; cross-tenant isolation of the new tables is the generated suite.
 */

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pubRaw = publicKey
  .export({ format: "der", type: "spki" })
  .subarray(-32)
  .toString("base64url");

let customer: TestCustomer;
let appSql: Sql;
let app: FastifyInstance;
let tdb: TenantDatabase;

const tenant = uuidv7();
const tenantNoMods = uuidv7();
const uOwner = uuidv7();
const uKeeper = uuidv7(); // stock_keeper: inventory.manage but NOT inventory.approve_variance
const uPlatform = uuidv7();
let main = "";
let branch = "";

const DAY = 86_400_000;
const iso = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const today = Date.now();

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
    bodyLimit: 16_777_216,
    auth: {
      appName: "COMDIGIT POS",
      secret: "test-auth-secret-abcdef-123456",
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
    tenant: { tenantId: undefined, multiTenant: true },
    licencePublicKey: pubRaw,
  };
}

async function insertUser(sql: Sql, id: string): Promise<void> {
  await sql`
    INSERT INTO "user" (id, name, email, email_verified)
    VALUES (${id}, ${`u-${id}`}, ${`${id}@example.test`}, true)
  `;
}

function req(
  method: "GET" | "POST" | "PUT",
  url: string,
  opts: { tenant: string; user?: string; payload?: unknown },
) {
  const headers: Record<string, string> = { "x-tenant-id": opts.tenant };
  if (opts.user) headers["x-user-id"] = opts.user;
  if (opts.payload !== undefined) headers["content-type"] = "application/json";
  return app.inject({
    method,
    url,
    headers,
    ...(opts.payload !== undefined ? { payload: opts.payload as object } : {}),
  });
}

async function makeVariant(
  t: string,
  user: string,
  sku: string,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const prod = await req("POST", "/catalog/products", {
    tenant: t,
    user,
    payload: { sku, name: `P-${sku}`, ...extra },
  });
  expect(prod.statusCode).toBe(201);
  const variants = await req("GET", `/catalog/variants?productId=${prod.json().product.id}`, {
    tenant: t,
    user,
  });
  return variants.json().variants[0].id as string;
}

function movement(t: string, user: string, m: Record<string, unknown>) {
  return req("POST", "/inventory/movements", { tenant: t, user, payload: { movements: [m] } });
}

async function levelAt(t: string, user: string, variantId: string, locationId: string) {
  const res = await req(
    "GET",
    `/inventory/levels/one?variantId=${variantId}&locationId=${locationId}`,
    { tenant: t, user },
  );
  return res.json().level.qtyMilli as number;
}

async function withTenant<T>(t: string, fn: (ctx: RouteContext) => Promise<T>): Promise<T> {
  return tdb.runInTenantTx({ tenantId: t }, (tx) =>
    fn({ tx, tenantId: t } as unknown as RouteContext),
  );
}

async function licence(t: string, modules: string[]): Promise<void> {
  const payload: LicencePayload = {
    version: 1,
    customerId: `cust-${t.slice(0, 8)}`,
    instanceId: `inst-${t.slice(0, 8)}`,
    modules,
    limits: { locations: null, terminals: null, users: null },
    channel: "stable",
    issuedAt: "2026-01-01T00:00:00.000Z",
    serviceUntil: "2099-01-01T00:00:00.000Z",
    hostingUntil: null,
    expiresAt: "2099-01-01T00:00:00.000Z",
  };
  const res = await req("POST", "/licence", {
    tenant: t,
    user: uPlatform,
    payload: signLicence(payload, privateKey),
  });
  expect(res.statusCode).toBe(200);
}

beforeAll(async () => {
  customer = await provisionTestCustomer();
  appSql = customer.app();
  tdb = new TenantDatabase(customer.creds.roles.app.url);
  _clearSettingsCaches();

  for (const id of [uOwner, uKeeper, uPlatform]) await insertUser(appSql, id);
  await appSql`INSERT INTO platform_admin (user_id) VALUES (${uPlatform})`;

  const seeded = await seedDemoTenant(appSql, {
    tenantId: tenant,
    name: "Transfers Shop",
    members: [
      { userId: uOwner, roleKeys: ["owner"], defaultLocationCode: "MAIN" },
      { userId: uKeeper, roleKeys: ["stock_keeper"], defaultLocationCode: "MAIN" },
    ],
  });
  await seedDemoTenant(appSql, {
    tenantId: tenantNoMods,
    name: "Bare Shop",
    members: [{ userId: uOwner, roleKeys: ["owner"], defaultLocationCode: "MAIN" }],
  });
  main = seeded.locationIdsByCode.MAIN as string;
  branch = seeded.locationIdsByCode.BR01 as string;

  ({ app } = await buildApp(configFor(customer.creds.roles.app.url), {
    testIdentity: headerIdentity,
  }));
  await app.ready();

  await licence(tenant, ["multi-location", "transfers", "stock-take", "batches-expiry"]);
  await licence(tenantNoMods, ["multi-location"]);
  _clearSettingsCaches();
}, 90_000);

afterAll(async () => {
  await app?.close();
  await tdb?.close();
  await customer?.cleanup();
});

describe("transfers", () => {
  it("full lifecycle conserves stock: MAIN − 10 = BR01 + 10", async () => {
    const v = await makeVariant(tenant, uOwner, "TR-FULL");
    expect(
      (
        await movement(tenant, uOwner, {
          variantId: v,
          locationId: main,
          qtyMilli: 50_000,
          reason: "opening",
        })
      ).statusCode,
    ).toBe(201);

    const created = await req("POST", "/inventory/transfers", {
      tenant,
      user: uOwner,
      payload: {
        fromLocationId: main,
        toLocationId: branch,
        lines: [{ variantId: v, qtyMilli: 10_000 }],
      },
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().transfer.id as string;

    const send = await req("POST", `/inventory/transfers/${id}/send`, { tenant, user: uOwner });
    expect(send.statusCode).toBe(200);
    expect(send.json().transfer.status).toBe("sent");
    // Out at the source, nothing yet at the destination: in-transit = 10.
    expect(await levelAt(tenant, uOwner, v, main)).toBe(40_000);
    expect(await levelAt(tenant, uOwner, v, branch)).toBe(0);

    const lineId = created.json().lines[0].id as string;
    const recv = await req("POST", `/inventory/transfers/${id}/receive`, {
      tenant,
      user: uOwner,
      payload: { lines: [{ lineId, receivedMilli: 10_000 }] },
    });
    expect(recv.statusCode).toBe(200);
    expect(recv.json().transfer.status).toBe("received");
    expect(await levelAt(tenant, uOwner, v, main)).toBe(40_000);
    expect(await levelAt(tenant, uOwner, v, branch)).toBe(10_000);
    // Balance: dispatched 10 = received 10 + in-transit 0.
    expect(recv.json().lines[0].receivedQtyMilli).toBe(10_000);
  });

  it("partial receipt records a discrepancy and requires a reason on close", async () => {
    const v = await makeVariant(tenant, uOwner, "TR-PARTIAL");
    await movement(tenant, uOwner, {
      variantId: v,
      locationId: main,
      qtyMilli: 20_000,
      reason: "opening",
    });
    const created = await req("POST", "/inventory/transfers", {
      tenant,
      user: uOwner,
      payload: {
        fromLocationId: main,
        toLocationId: branch,
        lines: [{ variantId: v, qtyMilli: 8_000 }],
      },
    });
    const id = created.json().transfer.id as string;
    const lineId = created.json().lines[0].id as string;
    await req("POST", `/inventory/transfers/${id}/send`, { tenant, user: uOwner });

    // Receive only 5 of 8.
    const recv = await req("POST", `/inventory/transfers/${id}/receive`, {
      tenant,
      user: uOwner,
      payload: { lines: [{ lineId, receivedMilli: 5_000 }] },
    });
    expect(recv.statusCode).toBe(200);
    expect(recv.json().transfer.status).toBe("sent"); // still open — not fully received

    // Cannot over-receive the remainder.
    const over = await req("POST", `/inventory/transfers/${id}/receive`, {
      tenant,
      user: uOwner,
      payload: { lines: [{ lineId, receivedMilli: 9_000 }] },
    });
    expect(over.statusCode).toBe(400);

    // Close short without a reason is rejected.
    const closeNoReason = await req("POST", `/inventory/transfers/${id}/close`, {
      tenant,
      user: uOwner,
      payload: {},
    });
    expect(closeNoReason.statusCode).toBe(400);

    const close = await req("POST", `/inventory/transfers/${id}/close`, {
      tenant,
      user: uOwner,
      payload: { discrepancyReason: "3 units damaged in transit" },
    });
    expect(close.statusCode).toBe(200);
    expect(close.json().transfer.status).toBe("closed");
    expect(close.json().lines[0].discrepancyReason).toBe("3 units damaged in transit");
    // Conservation: MAIN lost all 8 dispatched, BR01 gained 5, 3 recorded as the discrepancy.
    expect(await levelAt(tenant, uOwner, v, main)).toBe(12_000);
    expect(await levelAt(tenant, uOwner, v, branch)).toBe(5_000);
  });

  it("rejects duplicate lineIds in one receipt that together over-receive (regression)", async () => {
    const v = await makeVariant(tenant, uOwner, "TR-DUP");
    await movement(tenant, uOwner, {
      variantId: v,
      locationId: main,
      qtyMilli: 10_000,
      reason: "opening",
    });
    const created = await req("POST", "/inventory/transfers", {
      tenant,
      user: uOwner,
      payload: {
        fromLocationId: main,
        toLocationId: branch,
        lines: [{ variantId: v, qtyMilli: 3_000 }],
      },
    });
    const id = created.json().transfer.id as string;
    const lineId = created.json().lines[0].id as string;
    await req("POST", `/inventory/transfers/${id}/send`, { tenant, user: uOwner });

    // Two entries for the same line that each fit (3 in transit) but sum to 6 > 3.
    const dup = await req("POST", `/inventory/transfers/${id}/receive`, {
      tenant,
      user: uOwner,
      payload: {
        lines: [
          { lineId, receivedMilli: 3_000 },
          { lineId, receivedMilli: 3_000 },
        ],
      },
    });
    expect(dup.statusCode).toBe(400); // aggregated 6 > 3 is refused

    // No phantom stock was created at the destination.
    expect(await levelAt(tenant, uOwner, v, branch)).toBe(0);
    expect(await levelAt(tenant, uOwner, v, main)).toBe(7_000); // 10 − 3 dispatched, still in transit
  });

  it("blocks dispatch of an expired batch", async () => {
    const v = await makeVariant(tenant, uOwner, "TR-EXP", { trackBatch: true });
    const batchRes = await req("POST", "/inventory/batches", {
      tenant,
      user: uOwner,
      payload: { variantId: v, lotNo: "LOT-EXP", expiryDate: iso(today - 2 * DAY) },
    });
    const batchId = batchRes.json().batch.id as string;
    await movement(tenant, uOwner, {
      variantId: v,
      locationId: main,
      qtyMilli: 10_000,
      reason: "opening",
      batchId,
    });
    const created = await req("POST", "/inventory/transfers", {
      tenant,
      user: uOwner,
      payload: {
        fromLocationId: main,
        toLocationId: branch,
        lines: [{ variantId: v, batchId, qtyMilli: 2_000 }],
      },
    });
    const id = created.json().transfer.id as string;
    const send = await req("POST", `/inventory/transfers/${id}/send`, { tenant, user: uOwner });
    expect(send.statusCode).toBe(422);
    expect(send.json().code).toBe("batch-expired");
  });

  it("requires the transfers module", async () => {
    const v = await makeVariant(tenantNoMods, uOwner, "TR-OFF");
    const created = await req("POST", "/inventory/transfers", {
      tenant: tenantNoMods,
      user: uOwner,
      payload: {
        fromLocationId: main,
        toLocationId: branch,
        lines: [{ variantId: v, qtyMilli: 1_000 }],
      },
    });
    expect(created.statusCode).toBe(422);
    expect(created.json().code).toBe("module-feature-disabled");
  });
});

describe("stock-takes", () => {
  it("freeze → merge counters → approve posts variance + audit, and preserves post-freeze sales", async () => {
    const v = await makeVariant(tenant, uOwner, "ST-1");
    // Opening level 100 at MAIN.
    await movement(tenant, uOwner, {
      variantId: v,
      locationId: main,
      qtyMilli: 100_000,
      reason: "opening",
    });

    const created = await req("POST", "/inventory/stock-counts", {
      tenant,
      user: uOwner,
      payload: { locationId: main, scope: "full" },
    });
    expect(created.statusCode).toBe(201);
    const id = created.json().count.id as string;

    const freeze = await req("POST", `/inventory/stock-counts/${id}/freeze`, {
      tenant,
      user: uOwner,
    });
    expect(freeze.statusCode).toBe(200);
    const snapLine = freeze.json().lines.find((l: { variantId: string }) => l.variantId === v);
    expect(snapLine.snapshotQtyMilli).toBe(100_000);

    // A sale happens AFTER the freeze: level drops to 95.
    await movement(tenant, uOwner, {
      variantId: v,
      locationId: main,
      qtyMilli: -5_000,
      reason: "sale",
    });

    // Two counters each tally part of the shelf; merged counted = 90 (so true shrinkage vs snapshot = -10).
    const c1 = await req("POST", `/inventory/stock-counts/${id}/entries`, {
      tenant,
      user: uOwner,
      payload: { entries: [{ variantId: v, qtyMilli: 50_000 }] },
    });
    expect(c1.statusCode).toBe(200);
    const c2 = await req("POST", `/inventory/stock-counts/${id}/entries`, {
      tenant,
      user: uKeeper,
      payload: { entries: [{ variantId: v, qtyMilli: 40_000 }] },
    });
    expect(c2.statusCode).toBe(200);
    const merged = c2.json().lines.find((l: { variantId: string }) => l.variantId === v);
    expect(merged.countedQtyMilli).toBe(90_000);
    expect(merged.varianceQtyMilli).toBe(-10_000); // counted 90 − snapshot 100

    await req("POST", `/inventory/stock-counts/${id}/review`, { tenant, user: uOwner });

    const approve = await req("POST", `/inventory/stock-counts/${id}/approve`, {
      tenant,
      user: uOwner,
      payload: { note: "approved after recount" },
    });
    expect(approve.statusCode).toBe(200);
    expect(approve.json().count.status).toBe("approved");

    // Snapshot-based: level was 95 (100 − 5 sold); variance −10 applied → 85 = counted 90 − 5 sold.
    expect(await levelAt(tenant, uOwner, v, main)).toBe(85_000);

    // An audit entry was written for the approval.
    const audits = await withTenant(
      tenant,
      (ctx) =>
        ctx.tx`select count(*)::int as n from audit_log
             where action = 'inventory.count.approve' and entity_id = ${id}`,
    );
    expect((audits as unknown as { n: number }[])[0]?.n).toBe(1);
  });

  it("variance approval needs the approve permission (stock_keeper is refused)", async () => {
    const v = await makeVariant(tenant, uOwner, "ST-PERM");
    await movement(tenant, uOwner, {
      variantId: v,
      locationId: main,
      qtyMilli: 10_000,
      reason: "opening",
    });
    const created = await req("POST", "/inventory/stock-counts", {
      tenant,
      user: uKeeper,
      payload: { locationId: main, scope: "full" },
    });
    const id = created.json().count.id as string;
    await req("POST", `/inventory/stock-counts/${id}/freeze`, { tenant, user: uKeeper });
    await req("POST", `/inventory/stock-counts/${id}/entries`, {
      tenant,
      user: uKeeper,
      payload: { entries: [{ variantId: v, qtyMilli: 9_000 }] },
    });
    // The stock keeper can run the count but not approve the variance.
    const approve = await req("POST", `/inventory/stock-counts/${id}/approve`, {
      tenant,
      user: uKeeper,
      payload: {},
    });
    expect(approve.statusCode).toBe(403);
  });

  it("requires the stock-take module", async () => {
    const created = await req("POST", "/inventory/stock-counts", {
      tenant: tenantNoMods,
      user: uOwner,
      payload: { locationId: main, scope: "full" },
    });
    expect(created.statusCode).toBe(422);
    expect(created.json().code).toBe("module-feature-disabled");
  });
});
