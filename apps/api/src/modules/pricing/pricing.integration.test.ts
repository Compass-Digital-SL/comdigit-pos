import { generateKeyPairSync } from "node:crypto";
import { type Sql, seedDemoTenant } from "@comdigit/db";
import { provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import { type LicencePayload, signLicence } from "@comdigit/modules";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AppConfig } from "../../config.js";
import { headerIdentity } from "../../test-support.js";
import { _clearSettingsCaches } from "../settings/service.js";

/**
 * T14 server acceptance, against a real database. Covers the pricing/VAT settings
 * (defaults + the VAT-1 TIN rule), the price list with module gating of scoped
 * prices (price-levels / multi-location / units-conversion), and tax rates.
 * Cross-tenant isolation for every pricing table is proven by the generated
 * suite in packages/db.
 */

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pubRaw = publicKey
  .export({ format: "der", type: "spki" })
  .subarray(-32)
  .toString("base64url");

let customer: TestCustomer;
let appSql: Sql;
let app: FastifyInstance;

const tenantDemo = uuidv7(); // no licence → scoped-price features gated off
const tenantLic = uuidv7(); // licence enables price-levels/multi-location/units
const uDemo = uuidv7();
const uLic = uuidv7();
const uPlatform = uuidv7();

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
  method: "GET" | "POST" | "PATCH" | "DELETE",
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

beforeAll(async () => {
  customer = await provisionTestCustomer();
  appSql = customer.app();
  _clearSettingsCaches();

  for (const id of [uDemo, uLic, uPlatform]) await insertUser(appSql, id);
  await appSql`INSERT INTO platform_admin (user_id) VALUES (${uPlatform})`;

  await seedDemoTenant(appSql, {
    tenantId: tenantDemo,
    name: "Demo Shop",
    members: [{ userId: uDemo, roleKeys: ["owner"], defaultLocationCode: "MAIN" }],
  });
  await seedDemoTenant(appSql, {
    tenantId: tenantLic,
    name: "Licensed Shop",
    members: [{ userId: uLic, roleKeys: ["owner"], defaultLocationCode: "MAIN" }],
  });

  ({ app } = await buildApp(configFor(customer.creds.roles.app.url), {
    testIdentity: headerIdentity,
  }));
  await app.ready();

  const payload: LicencePayload = {
    version: 1,
    customerId: "cust-lic",
    instanceId: "inst-lic",
    modules: ["price-levels", "multi-location", "units-conversion"],
    limits: { locations: null, terminals: null, users: null },
    channel: "stable",
    issuedAt: "2026-01-01T00:00:00.000Z",
    serviceUntil: "2099-01-01T00:00:00.000Z",
    hostingUntil: null,
    expiresAt: "2099-01-01T00:00:00.000Z",
  };
  const signed = signLicence(payload, privateKey);
  const res = await req("POST", "/licence", {
    tenant: tenantLic,
    user: uPlatform,
    payload: signed,
  });
  expect(res.statusCode).toBe(200);
  _clearSettingsCaches();
}, 90_000);

afterAll(async () => {
  await app?.close();
  await customer?.cleanup();
});

/** Create a product and return its default variant id (T13 catalogue). */
async function makeVariant(tenant: string, user: string, sku: string): Promise<string> {
  const prod = await req("POST", "/catalog/products", {
    tenant,
    user,
    payload: { sku, name: `P-${sku}` },
  });
  expect(prod.statusCode).toBe(201);
  const id = prod.json().product.id;
  const variants = await req("GET", `/catalog/variants?productId=${id}`, { tenant, user });
  return variants.json().variants[0].id as string;
}

describe("pricing/VAT settings", () => {
  it("returns defaults and enforces the VAT-1 TIN rule", async () => {
    const get = await req("GET", "/pricing/settings", { tenant: tenantDemo, user: uDemo });
    expect(get.statusCode).toBe(200);
    expect(get.json().settings.pricingMode).toBe("inclusive");
    expect(get.json().settings.vatRegistered).toBe(false);

    // VAT-registered without a TIN is rejected.
    const bad = await req("PATCH", "/pricing/settings", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { vatRegistered: true },
    });
    expect(bad.statusCode).toBe(400);

    // With a 9-digit TIN it succeeds and persists.
    const ok = await req("PATCH", "/pricing/settings", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { vatRegistered: true, vatTin: "123456789", pricingMode: "exclusive" },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().settings.vatTin).toBe("123456789");
    expect(ok.json().settings.pricingMode).toBe("exclusive");
  });

  it("rejects a malformed TIN at the schema", async () => {
    const res = await req("PATCH", "/pricing/settings", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { vatTin: "12345" },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("prices and module gating", () => {
  it("creates an unscoped price without any module", async () => {
    const variantId = await makeVariant(tenantDemo, uDemo, "PR-1");
    const res = await req("POST", "/pricing/prices", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { variantId, unitPrice: 150_000 },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().price.unitPrice).toBe(150_000);

    const list = await req("GET", `/pricing/prices?variantId=${variantId}`, {
      tenant: tenantDemo,
      user: uDemo,
    });
    expect(list.json().prices.length).toBe(1);
  });

  it("rejects a price-level-scoped price when the module is off (422)", async () => {
    const variantId = await makeVariant(tenantDemo, uDemo, "PR-2");
    const res = await req("POST", "/pricing/prices", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { variantId, unitPrice: 100_000, priceLevelId: uuidv7() },
    });
    expect(res.statusCode).toBe(422);
  });

  it("allows a price level + scoped price when licensed", async () => {
    const level = await req("POST", "/pricing/price-levels", {
      tenant: tenantLic,
      user: uLic,
      payload: { code: "WHOLESALE", name: "Wholesale" },
    });
    expect(level.statusCode).toBe(201);
    const variantId = await makeVariant(tenantLic, uLic, "PR-3");
    const res = await req("POST", "/pricing/prices", {
      tenant: tenantLic,
      user: uLic,
      payload: { variantId, unitPrice: 90_000, priceLevelId: level.json().priceLevel.id },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().price.priceLevelId).toBe(level.json().priceLevel.id);
  });
});

describe("tax rates", () => {
  it("creates and lists a rate for a tax class", async () => {
    const tc = await req("POST", "/catalog/tax-classes", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { code: "STD", name: "Standard VAT" },
    });
    expect(tc.statusCode).toBe(201);
    const taxClassId = tc.json().taxClass.id;

    const rate = await req("POST", "/pricing/tax-rates", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { taxClassId, ppm: 180_000 },
    });
    expect(rate.statusCode).toBe(201);
    expect(rate.json().taxRate.ppm).toBe(180_000);

    const list = await req("GET", `/pricing/tax-rates?taxClassId=${taxClassId}`, {
      tenant: tenantDemo,
      user: uDemo,
    });
    expect(list.json().taxRates.length).toBe(1);
  });

  it("rejects a negative rate at the schema", async () => {
    const tc = await req("POST", "/catalog/tax-classes", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { code: "NEG", name: "Bad" },
    });
    const res = await req("POST", "/pricing/tax-rates", {
      tenant: tenantDemo,
      user: uDemo,
      payload: { taxClassId: tc.json().taxClass.id, ppm: -1 },
    });
    expect(res.statusCode).toBe(400);
  });
});
