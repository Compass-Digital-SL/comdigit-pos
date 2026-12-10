import { generateKeyPairSync } from "node:crypto";
import { type Sql, seedDemoTenant } from "@comdigit/db";
import { provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import { type LicencePayload, signLicence } from "@comdigit/modules";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AppConfig } from "../../config.js";
import { _clearSettingsCaches } from "../settings/service.js";

/**
 * T17 acceptance, against a real database. Covers: the append-only ledger and the
 * invariant that a level equals its ledger sum; weighted-average cost against
 * hand-calculated fixtures; the oversell policy (allow vs warn) and the negative
 * / low-stock lists; reorder points; nightly-style level verification;
 * serial/IMEI registration (incl. Luhn), a serial sold once (second online sale
 * rejected, simulated offline double-sale queues a conflict), warranty lookup,
 * serial history and conflict resolution. Cross-tenant isolation + append-only
 * grants for every inventory table are proven by the generated suite in
 * packages/db.
 */

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pubRaw = publicKey
  .export({ format: "der", type: "spki" })
  .subarray(-32)
  .toString("base64url");

let customer: TestCustomer;
let appSql: Sql;
let app: FastifyInstance;

const tenant = uuidv7();
const uOwner = uuidv7();
const uPlatform = uuidv7();
let mainLocation = "";
let variantA = "";
let variantB = "";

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
  method: "GET" | "POST" | "PATCH" | "PUT" | "DELETE",
  url: string,
  opts: { user?: string; payload?: unknown } = {},
) {
  const headers: Record<string, string> = { "x-tenant-id": tenant };
  if (opts.user) headers["x-user-id"] = opts.user;
  if (opts.payload !== undefined) headers["content-type"] = "application/json";
  return app.inject({
    method,
    url,
    headers,
    ...(opts.payload !== undefined ? { payload: opts.payload as object } : {}),
  });
}

beforeAll(async () => {
  customer = await provisionTestCustomer();
  appSql = customer.app();
  _clearSettingsCaches();

  for (const id of [uOwner, uPlatform]) await insertUser(appSql, id);
  await appSql`INSERT INTO platform_admin (user_id) VALUES (${uPlatform})`;

  const seeded = await seedDemoTenant(appSql, {
    tenantId: tenant,
    name: "Serial Shop",
    members: [{ userId: uOwner, roleKeys: ["owner"], defaultLocationCode: "MAIN" }],
  });
  mainLocation = seeded.locationIdsByCode.MAIN as string;

  ({ app } = await buildApp(configFor(customer.creds.roles.app.url)));
  await app.ready();

  const payload: LicencePayload = {
    version: 1,
    customerId: "cust",
    instanceId: "inst",
    modules: ["serials-warranty"],
    limits: { locations: null, terminals: null, users: null },
    channel: "stable",
    issuedAt: "2026-01-01T00:00:00.000Z",
    serviceUntil: "2099-01-01T00:00:00.000Z",
    hostingUntil: null,
    expiresAt: "2099-01-01T00:00:00.000Z",
  };
  const signed = signLicence(payload, privateKey);
  const lic = await req("POST", "/licence", { user: uPlatform, payload: signed });
  expect(lic.statusCode).toBe(200);
  _clearSettingsCaches();

  // Two products → two default variants.
  const pa = await req("POST", "/catalog/products", {
    user: uOwner,
    payload: { sku: "PHONE-A", name: "Phone A", trackSerial: true, warrantyMonths: 12 },
  });
  expect(pa.statusCode).toBe(201);
  const va = await req("GET", `/catalog/variants?productId=${pa.json().product.id}`, {
    user: uOwner,
  });
  variantA = va.json().variants[0].id;

  const pb = await req("POST", "/catalog/products", {
    user: uOwner,
    payload: { sku: "WIDGET-B", name: "Widget B" },
  });
  const vb = await req("GET", `/catalog/variants?productId=${pb.json().product.id}`, {
    user: uOwner,
  });
  variantB = vb.json().variants[0].id;
}, 90_000);

afterAll(async () => {
  await app?.close();
  await customer?.cleanup();
});

describe("ledger + levels", () => {
  it("a level equals the sum of its movements, and weighted-average cost matches fixtures", async () => {
    // +10 units @ 100, then +10 units @ 200 → avg 150; qty 20 units = 20000 milli.
    const a1 = await req("POST", "/inventory/adjustments", {
      user: uOwner,
      payload: {
        variantId: variantB,
        locationId: mainLocation,
        qtyMilli: 10_000,
        reason: "opening",
        unitCostMinor: 100,
      },
    });
    expect(a1.statusCode).toBe(201);
    expect(a1.json().level.avgCostMinor).toBe(100);

    const a2 = await req("POST", "/inventory/adjustments", {
      user: uOwner,
      payload: {
        variantId: variantB,
        locationId: mainLocation,
        qtyMilli: 10_000,
        reason: "opening",
        unitCostMinor: 200,
      },
    });
    expect(a2.statusCode).toBe(201);
    expect(a2.json().level.qtyMilli).toBe(20_000);
    expect(a2.json().level.avgCostMinor).toBe(150);

    // Sell 5 units (negative movement); the avg is unchanged, the ledger sum holds.
    const a3 = await req("POST", "/inventory/adjustments", {
      user: uOwner,
      payload: {
        variantId: variantB,
        locationId: mainLocation,
        qtyMilli: -5_000,
        reason: "adjustment",
      },
    });
    expect(a3.statusCode).toBe(201);
    expect(a3.json().level.qtyMilli).toBe(15_000);
    expect(a3.json().level.avgCostMinor).toBe(150);

    const level = await req(
      "GET",
      `/inventory/level?variantId=${variantB}&locationId=${mainLocation}`,
      {
        user: uOwner,
      },
    );
    expect(level.json().level.qtyMilli).toBe(15_000);

    // The ledger-vs-level verification reports no drift.
    const verify = await req("GET", "/inventory/levels/verify", { user: uOwner });
    expect(verify.statusCode).toBe(200);
    expect(verify.json().drift.length).toBe(0);
  });

  it("the app role cannot UPDATE or DELETE a movement", async () => {
    const ok = await req("GET", `/inventory/movements?variantId=${variantB}`, { user: uOwner });
    const movementId = ok.json().movements[0].id;
    // The app role has no UPDATE/DELETE privilege on the append-only ledger, so
    // the statement is rejected before RLS even matters (permission denied).
    await expect(
      appSql`update stock_movements set note = 'tampered' where id = ${movementId}`,
    ).rejects.toThrow();
  });
});

describe("oversell policy", () => {
  it("allow (default) permits going negative and flags it on the negative list", async () => {
    const adj = await req("POST", "/inventory/adjustments", {
      user: uOwner,
      payload: {
        variantId: variantA,
        locationId: mainLocation,
        qtyMilli: -3_000,
        reason: "adjustment",
      },
    });
    expect(adj.statusCode).toBe(201);
    expect(adj.json().oversold).toBe(true);
    expect(adj.json().level.qtyMilli).toBe(-3_000);

    const neg = await req("GET", `/inventory/levels?locationId=${mainLocation}&negative=true`, {
      user: uOwner,
    });
    expect(neg.json().levels.some((l: { variantId: string }) => l.variantId === variantA)).toBe(
      true,
    );
  });

  it("warn blocks a movement that would go negative", async () => {
    const set = await req("PATCH", "/inventory/settings", {
      user: uOwner,
      payload: { oversellPolicy: "warn" },
    });
    expect(set.json().settings.oversellPolicy).toBe("warn");

    const blocked = await req("POST", "/inventory/adjustments", {
      user: uOwner,
      payload: {
        variantId: variantB,
        locationId: mainLocation,
        qtyMilli: -1_000_000,
        reason: "adjustment",
      },
    });
    expect(blocked.statusCode).toBe(409);

    // Restore allow for later tests.
    await req("PATCH", "/inventory/settings", {
      user: uOwner,
      payload: { oversellPolicy: "allow" },
    });
  });
});

describe("reorder points + low stock", () => {
  it("flags a variant at or below its reorder point", async () => {
    await req("PUT", "/inventory/reorder", {
      user: uOwner,
      payload: {
        variantId: variantB,
        locationId: mainLocation,
        reorderPointMilli: 20_000,
        reorderQtyMilli: 50_000,
      },
    });
    const low = await req("GET", `/inventory/levels?locationId=${mainLocation}&lowStock=true`, {
      user: uOwner,
    });
    const row = low.json().levels.find((l: { variantId: string }) => l.variantId === variantB);
    expect(row).toBeDefined();
    expect(row.lowStock).toBe(true);
  });
});

describe("serials + warranty", () => {
  it("rejects an invalid IMEI and registers a valid one", async () => {
    const bad = await req("POST", "/inventory/serials", {
      user: uOwner,
      payload: {
        variantId: variantA,
        serialNo: "123",
        serialType: "imei",
        locationId: mainLocation,
      },
    });
    expect(bad.statusCode).toBe(400);

    const ok = await req("POST", "/inventory/serials", {
      user: uOwner,
      payload: {
        variantId: variantA,
        serialNo: "490154203237518",
        serialType: "imei",
        locationId: mainLocation,
        unitCostMinor: 50_000,
      },
    });
    expect(ok.statusCode).toBe(201);
    expect(ok.json().serial.status).toBe("in_stock");
  });

  it("sells a serial once; a second online sale is rejected", async () => {
    const reg = await req("POST", "/inventory/serials", {
      user: uOwner,
      payload: { variantId: variantA, serialNo: "SN-ONCE-1", locationId: mainLocation },
    });
    const id = reg.json().serial.id;

    const sell = await req("POST", `/inventory/serials/${id}/sell`, {
      user: uOwner,
      payload: { saleRefId: uuidv7(), customerRefId: uuidv7(), warrantyMonths: 24 },
    });
    expect(sell.statusCode).toBe(200);
    expect(sell.json().serial.status).toBe("sold");
    expect(sell.json().conflictId).toBeNull();

    const again = await req("POST", `/inventory/serials/${id}/sell`, {
      user: uOwner,
      payload: { saleRefId: uuidv7() },
    });
    expect(again.statusCode).toBe(409);

    // Warranty lookup returns sale, customer and end date.
    const w = await req("GET", "/inventory/warranty/SN-ONCE-1", { user: uOwner });
    expect(w.statusCode).toBe(200);
    expect(w.json().warranty.saleRefId).not.toBeNull();
    expect(w.json().warranty.customerRefId).not.toBeNull();
    expect(w.json().warranty.warrantyEnd).not.toBeNull();
    expect(w.json().warranty.underWarranty).toBe(true);

    // History shows register → sold.
    const hist = await req("GET", `/inventory/serials/${id}/history`, { user: uOwner });
    const statuses = hist.json().events.map((e: { toStatus: string }) => e.toStatus);
    expect(statuses).toEqual(["in_stock", "sold"]);
  });

  it("a simulated offline double-sale queues a conflict that can be resolved", async () => {
    const reg = await req("POST", "/inventory/serials", {
      user: uOwner,
      payload: { variantId: variantA, serialNo: "SN-DUP-1", locationId: mainLocation },
    });
    const id = reg.json().serial.id;

    await req("POST", `/inventory/serials/${id}/sell`, {
      user: uOwner,
      payload: { saleRefId: uuidv7() },
    });

    const offline = await req("POST", `/inventory/serials/${id}/sell`, {
      user: uOwner,
      payload: { saleRefId: uuidv7(), offlineConflict: true },
    });
    expect(offline.statusCode).toBe(200);
    expect(offline.json().conflictId).not.toBeNull();

    const open = await req("GET", "/inventory/serial-conflicts", { user: uOwner });
    expect(
      open.json().conflicts.some((c: { id: string }) => c.id === offline.json().conflictId),
    ).toBe(true);

    const resolved = await req(
      "POST",
      `/inventory/serial-conflicts/${offline.json().conflictId}/resolve`,
      { user: uOwner, payload: { resolution: "reverse_one", note: "reversed the duplicate" } },
    );
    expect(resolved.statusCode).toBe(200);
    expect(resolved.json().conflict.status).toBe("resolved");

    const stillOpen = await req("GET", "/inventory/serial-conflicts", { user: uOwner });
    expect(
      stillOpen.json().conflicts.some((c: { id: string }) => c.id === offline.json().conflictId),
    ).toBe(false);
  });

  it("gates serial registration when the module is off", async () => {
    // A second tenant with no serials-warranty licence.
    const t2 = uuidv7();
    const u2 = uuidv7();
    await insertUser(appSql, u2);
    const seeded = await seedDemoTenant(appSql, {
      tenantId: t2,
      name: "No Serials Shop",
      members: [{ userId: u2, roleKeys: ["owner"], defaultLocationCode: "MAIN" }],
    });
    _clearSettingsCaches();
    const loc2 = seeded.locationIdsByCode.MAIN as string;
    const p = await app.inject({
      method: "POST",
      url: "/catalog/products",
      headers: { "x-tenant-id": t2, "x-user-id": u2, "content-type": "application/json" },
      payload: { sku: "X", name: "X" },
    });
    const v = await app.inject({
      method: "GET",
      url: `/catalog/variants?productId=${p.json().product.id}`,
      headers: { "x-tenant-id": t2, "x-user-id": u2 },
    });
    const res = await app.inject({
      method: "POST",
      url: "/inventory/serials",
      headers: { "x-tenant-id": t2, "x-user-id": u2, "content-type": "application/json" },
      payload: { variantId: v.json().variants[0].id, serialNo: "SN-1", locationId: loc2 },
    });
    expect(res.statusCode).toBe(400);
  });
});
