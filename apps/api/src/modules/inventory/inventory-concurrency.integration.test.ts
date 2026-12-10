import { type Sql, seedDemoTenant } from "@comdigit/db";
import { provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AppConfig } from "../../config.js";
import { _clearSettingsCaches } from "../settings/service.js";

/**
 * T17 concurrency acceptance: 50 parallel sales of the same variant must not lose
 * an update. Each adjustment inserts a movement and increments the level in the
 * same transaction via an atomic `INSERT … ON CONFLICT DO UPDATE`, which
 * serialises writers on the level row. After 50 concurrent −1-unit movements the
 * level must be exactly −50 units and the ledger sum must agree.
 */

let customer: TestCustomer;
let appSql: Sql;
let app: FastifyInstance;

const tenant = uuidv7();
const uOwner = uuidv7();
let mainLocation = "";
let variant = "";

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
    licencePublicKey: "unused",
  };
}

function req(method: "GET" | "POST", url: string, payload?: unknown) {
  return app.inject({
    method,
    url,
    headers: { "x-tenant-id": tenant, "x-user-id": uOwner, "content-type": "application/json" },
    ...(payload !== undefined ? { payload: payload as object } : {}),
  });
}

beforeAll(async () => {
  customer = await provisionTestCustomer();
  appSql = customer.app();
  _clearSettingsCaches();
  await appSql`
    INSERT INTO "user" (id, name, email, email_verified)
    VALUES (${uOwner}, 'owner', ${`${uOwner}@example.test`}, true)
  `;
  const seeded = await seedDemoTenant(appSql, {
    tenantId: tenant,
    name: "Busy Till",
    members: [{ userId: uOwner, roleKeys: ["owner"], defaultLocationCode: "MAIN" }],
  });
  mainLocation = seeded.locationIdsByCode.MAIN as string;

  ({ app } = await buildApp(configFor(customer.creds.roles.app.url)));
  await app.ready();

  const p = await req("POST", "/catalog/products", { sku: "HOT", name: "Hot Item" });
  const v = await req("GET", `/catalog/variants?productId=${p.json().product.id}`);
  variant = v.json().variants[0].id;
}, 90_000);

afterAll(async () => {
  await app?.close();
  await customer?.cleanup();
});

describe("concurrent movements", () => {
  it("50 parallel sales of the same variant do not lose an update", async () => {
    const N = 50;
    const results = await Promise.all(
      Array.from({ length: N }, () =>
        req("POST", "/inventory/adjustments", {
          variantId: variant,
          locationId: mainLocation,
          qtyMilli: -1_000,
          reason: "adjustment",
        }),
      ),
    );
    for (const r of results) expect(r.statusCode).toBe(201);

    const level = await req(
      "GET",
      `/inventory/level?variantId=${variant}&locationId=${mainLocation}`,
    );
    expect(level.json().level.qtyMilli).toBe(-N * 1_000);

    // The ledger sum equals the level (no drift).
    const verify = await req("GET", "/inventory/levels/verify");
    expect(verify.json().drift.length).toBe(0);

    const movements = await req(
      "GET",
      `/inventory/movements?variantId=${variant}&locationId=${mainLocation}`,
    );
    expect(movements.json().movements.length).toBe(N);
  });
});
