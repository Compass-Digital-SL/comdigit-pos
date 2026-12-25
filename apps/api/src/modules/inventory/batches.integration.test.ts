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
import { scanNearExpiry } from "./batches.js";

/**
 * T18 acceptance against a real database: FEFO allocation is earliest-expiry
 * first; an expired batch cannot be sold (block on) but can be written off, and is
 * sellable when the retail block is off; recall trace returns a batch's sales and
 * remaining stock quickly; the near-expiry scan raises an alert once per batch per
 * threshold (idempotent). FEFO/expiry arithmetic itself is property-tested in
 * @comdigit/core; cross-tenant isolation of the new tables is covered by the
 * generated suite in packages/db.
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

const tenantRx = uuidv7(); // batches-expiry; block on by default
const tenantRetail = uuidv7(); // batches-expiry; block switched off
const uRx = uuidv7();
const uRetail = uuidv7();
const uPlatform = uuidv7();
let locRx = "";
let locRetail = "";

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

async function makeVariant(tenant: string, user: string, sku: string): Promise<string> {
  const prod = await req("POST", "/catalog/products", {
    tenant,
    user,
    payload: { sku, name: `P-${sku}`, trackBatch: true },
  });
  expect(prod.statusCode).toBe(201);
  const variants = await req("GET", `/catalog/variants?productId=${prod.json().product.id}`, {
    tenant,
    user,
  });
  return variants.json().variants[0].id as string;
}

async function createBatch(
  tenant: string,
  user: string,
  variantId: string,
  lotNo: string,
  expiryDate: string | undefined,
  extra: Record<string, unknown> = {},
): Promise<string> {
  const res = await req("POST", "/inventory/batches", {
    tenant,
    user,
    payload: { variantId, lotNo, ...(expiryDate ? { expiryDate } : {}), ...extra },
  });
  expect(res.statusCode).toBe(201);
  return res.json().batch.id as string;
}

/** Record one movement via the API. */
function movement(
  tenant: string,
  user: string,
  m: Record<string, unknown>,
): ReturnType<typeof req> {
  return req("POST", "/inventory/movements", { tenant, user, payload: { movements: [m] } });
}

async function withTenant<T>(tenant: string, fn: (ctx: RouteContext) => Promise<T>): Promise<T> {
  return tdb.runInTenantTx({ tenantId: tenant }, (tx) =>
    fn({ tx, tenantId: tenant } as unknown as RouteContext),
  );
}

async function licence(tenant: string, modules: string[]): Promise<void> {
  const payload: LicencePayload = {
    version: 1,
    customerId: `cust-${tenant.slice(0, 8)}`,
    instanceId: `inst-${tenant.slice(0, 8)}`,
    modules,
    limits: { locations: null, terminals: null, users: null },
    channel: "stable",
    issuedAt: "2026-01-01T00:00:00.000Z",
    serviceUntil: "2099-01-01T00:00:00.000Z",
    hostingUntil: null,
    expiresAt: "2099-01-01T00:00:00.000Z",
  };
  const res = await req("POST", "/licence", {
    tenant,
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

  for (const id of [uRx, uRetail, uPlatform]) await insertUser(appSql, id);
  await appSql`INSERT INTO platform_admin (user_id) VALUES (${uPlatform})`;

  const rx = await seedDemoTenant(appSql, {
    tenantId: tenantRx,
    name: "Rx Shop",
    members: [{ userId: uRx, roleKeys: ["owner"], defaultLocationCode: "MAIN" }],
  });
  const retail = await seedDemoTenant(appSql, {
    tenantId: tenantRetail,
    name: "Retail Shop",
    members: [{ userId: uRetail, roleKeys: ["owner"], defaultLocationCode: "MAIN" }],
  });
  locRx = rx.locationIdsByCode.MAIN as string;
  locRetail = retail.locationIdsByCode.MAIN as string;

  ({ app } = await buildApp(configFor(customer.creds.roles.app.url), {
    testIdentity: headerIdentity,
  }));
  await app.ready();

  await licence(tenantRx, ["batches-expiry"]);
  await licence(tenantRetail, ["batches-expiry"]);
  // Retail switches the expired-sale block off (pharmacy would force it on).
  const put = await req("PUT", "/settings/batches-expiry", {
    tenant: tenantRetail,
    user: uRetail,
    payload: { scope: "tenant", values: { blockExpiredSale: false } },
  });
  expect(put.statusCode).toBe(200);
  _clearSettingsCaches();
}, 90_000);

afterAll(async () => {
  await app?.close();
  await tdb?.close();
  await customer?.cleanup();
});

describe("FEFO allocation", () => {
  it("draws earliest-expiry first across batches", async () => {
    const variant = await makeVariant(tenantRx, uRx, "FEFO-1");
    const late = await createBatch(tenantRx, uRx, variant, "LOT-LATE", iso(today + 400 * DAY));
    const early = await createBatch(tenantRx, uRx, variant, "LOT-EARLY", iso(today + 120 * DAY));
    // 3 units into the early batch, 10 into the late batch.
    for (const [batchId, qty] of [
      [early, 3_000],
      [late, 10_000],
    ] as const) {
      const r = await movement(tenantRx, uRx, {
        variantId: variant,
        locationId: locRx,
        qtyMilli: qty,
        reason: "opening",
        batchId,
      });
      expect(r.statusCode).toBe(201);
    }
    const alloc = await req(
      "GET",
      `/inventory/batches/allocate?variantId=${variant}&locationId=${locRx}&qtyMilli=5000`,
      { tenant: tenantRx, user: uRx },
    );
    expect(alloc.statusCode).toBe(200);
    const body = alloc.json();
    expect(body.lines).toEqual([
      { batchId: early, expiryDate: iso(today + 120 * DAY), qtyMilli: 3_000 },
      { batchId: late, expiryDate: iso(today + 400 * DAY), qtyMilli: 2_000 },
    ]);
    expect(body.allocatedMilli).toBe(5_000);
    expect(body.shortfallMilli).toBe(0);
    expect(body.blockExpired).toBe(true);
  });
});

describe("expired-batch block", () => {
  it("refuses a sale from an expired batch but allows a write-off, and the sale stands with the block off", async () => {
    // Rx (block on): open stock into an expired batch, then try to sell it.
    const vRx = await makeVariant(tenantRx, uRx, "EXP-1");
    const expiredRx = await createBatch(tenantRx, uRx, vRx, "LOT-EXP", iso(today - 2 * DAY));
    const open = await movement(tenantRx, uRx, {
      variantId: vRx,
      locationId: locRx,
      qtyMilli: 10_000,
      reason: "opening",
      batchId: expiredRx,
    });
    expect(open.statusCode).toBe(201);

    const sale = await movement(tenantRx, uRx, {
      variantId: vRx,
      locationId: locRx,
      qtyMilli: -1_000,
      reason: "sale",
      batchId: expiredRx,
    });
    expect(sale.statusCode).toBe(422);
    expect(sale.json().code).toBe("batch-expired");

    // A write-off adjustment of the expired stock is allowed.
    const writeOff = await movement(tenantRx, uRx, {
      variantId: vRx,
      locationId: locRx,
      qtyMilli: -10_000,
      reason: "count_variance",
      batchId: expiredRx,
    });
    expect(writeOff.statusCode).toBe(201);

    // Retail (block off): an expired batch can be sold.
    const vR = await makeVariant(tenantRetail, uRetail, "EXP-2");
    const expiredR = await createBatch(tenantRetail, uRetail, vR, "LOT-EXP", iso(today - 2 * DAY));
    await movement(tenantRetail, uRetail, {
      variantId: vR,
      locationId: locRetail,
      qtyMilli: 10_000,
      reason: "opening",
      batchId: expiredR,
    });
    const retailSale = await movement(tenantRetail, uRetail, {
      variantId: vR,
      locationId: locRetail,
      qtyMilli: -1_000,
      reason: "sale",
      batchId: expiredR,
    });
    expect(retailSale.statusCode).toBe(201);
  });
});

describe("recall trace (PH-8)", () => {
  it("returns remaining stock by location and every sale of a batch within 1s", async () => {
    const variant = await makeVariant(tenantRetail, uRetail, "RECALL-1");
    const batch = await createBatch(
      tenantRetail,
      uRetail,
      variant,
      "LOT-RECALL",
      iso(today + 200 * DAY),
      { mrpOverrideMinor: 1500 },
    );
    await movement(tenantRetail, uRetail, {
      variantId: variant,
      locationId: locRetail,
      qtyMilli: 100_000,
      reason: "opening",
      batchId: batch,
    });
    const saleRef = uuidv7();
    await movement(tenantRetail, uRetail, {
      variantId: variant,
      locationId: locRetail,
      qtyMilli: -4_000,
      reason: "sale",
      batchId: batch,
      refType: "sale",
      refId: saleRef,
    });

    const start = Date.now();
    const res = await req("GET", `/inventory/batches/${batch}/recall`, {
      tenant: tenantRetail,
      user: uRetail,
    });
    expect(Date.now() - start).toBeLessThan(1_000);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.batch.mrpOverrideMinor).toBe(1500);
    expect(body.remaining).toEqual([{ batchId: batch, locationId: locRetail, qtyMilli: 96_000 }]);
    expect(body.sales).toHaveLength(1);
    expect(body.sales[0].qtyMilli).toBe(-4_000);
    expect(body.sales[0].saleId).toBe(saleRef);
  });
});

describe("near-expiry scan (PH-5)", () => {
  it("alerts once per batch per threshold (idempotent)", async () => {
    const variant = await makeVariant(tenantRx, uRx, "NEAR-1");
    const soon = await createBatch(tenantRx, uRx, variant, "LOT-SOON", iso(today + 30 * DAY));
    // A batch far in the future must not alert at the 90-day threshold.
    const far = await createBatch(tenantRx, uRx, variant, "LOT-FAR", iso(today + 300 * DAY));
    for (const b of [soon, far]) {
      await movement(tenantRx, uRx, {
        variantId: variant,
        locationId: locRx,
        qtyMilli: 5_000,
        reason: "opening",
        batchId: b,
      });
    }
    const asOf = iso(today);
    const first = await withTenant(tenantRx, (ctx) => scanNearExpiry(ctx.tx, [90], asOf));
    expect(first.map((a) => a.batchId)).toContain(soon);
    expect(first.map((a) => a.batchId)).not.toContain(far);
    // A second run raises nothing new (the alert ledger is the idempotency guard).
    const second = await withTenant(tenantRx, (ctx) => scanNearExpiry(ctx.tx, [90], asOf));
    expect(second).toEqual([]);
  });
});
