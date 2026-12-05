import { generateKeyPairSync } from "node:crypto";
import { type Sql, seedDemoTenant } from "@comdigit/db";
import { provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import { type LicencePayload, signLicence } from "@comdigit/modules";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { z } from "zod";
import { buildApp } from "../../app.js";
import type { AppConfig } from "../../config.js";
import { defineRoute } from "../../registry/define-route.js";
import { _clearSettingsCaches } from "./service.js";

/**
 * T10 acceptance, against a real database. Covers: demo mode when no licence is
 * installed; a tampered licence is rejected and only a platform admin may
 * install; a disabled/unlicensed module's routes return 403 and it drops out of
 * capabilities; dependency enforcement on enable/disable; licence limits on
 * create (phones count as terminals); the 4-level settings hierarchy and schema
 * validation; and that an expired service period only flags `support_expired`
 * while the module's routes keep working (selling is never blocked).
 */

// An ephemeral signing key pair — the API is configured to verify against its
// public key, and tests sign licences with the matching private key.
const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pubRaw = publicKey
  .export({ format: "der", type: "spki" })
  .subarray(-32)
  .toString("base64url");

let customer: TestCustomer;
let appSql: Sql;
let app: FastifyInstance;

const tenant1 = uuidv7(); // licence / modules / settings / capabilities
const tenant2 = uuidv7(); // limits (controlled seed)
const uOwner = uuidv7();
const uOwner2 = uuidv7();
const uPlatform = uuidv7();
let mainLocationId: string;
let branchLocationId: string;
let t2MainLocationId: string;

// A licensable probe route (module `price-levels`) so the module guard can be
// exercised end to end — R1 licensable modules ship as empty stubs, so this is
// the honest way to prove "a disabled/unlicensed module's routes return 403".
const priceLevelsProbe = defineRoute({
  method: "GET",
  url: "/price-levels/_probe",
  module: "price-levels",
  permission: "price.override",
  rateClass: "read",
  summary: "Test probe for the module guard.",
  schema: { response: z.object({ ok: z.boolean() }) },
  handler: async () => ({ ok: true }),
});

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
  opts: { tenant: string; user?: string; location?: string; terminal?: string; payload?: unknown },
) {
  const headers: Record<string, string> = { "x-tenant-id": opts.tenant };
  if (opts.user) headers["x-user-id"] = opts.user;
  if (opts.location) headers["x-location-id"] = opts.location;
  if (opts.terminal) headers["x-terminal-id"] = opts.terminal;
  if (opts.payload !== undefined) headers["content-type"] = "application/json";
  return app.inject({
    method,
    url,
    headers,
    ...(opts.payload !== undefined ? { payload: opts.payload as object } : {}),
  });
}

function licence(overrides: Partial<LicencePayload>): { payload: unknown; signature: string } {
  const payload: LicencePayload = {
    version: 1,
    customerId: "cust-1",
    instanceId: "inst-1",
    modules: [],
    limits: { locations: null, terminals: null, users: null },
    channel: "stable",
    issuedAt: "2026-01-01T00:00:00.000Z",
    serviceUntil: "2099-01-01T00:00:00.000Z",
    hostingUntil: null,
    expiresAt: "2099-01-01T00:00:00.000Z",
    ...overrides,
  };
  return signLicence(payload, privateKey);
}

beforeAll(async () => {
  customer = await provisionTestCustomer();
  appSql = customer.app();
  _clearSettingsCaches();

  for (const id of [uOwner, uOwner2, uPlatform]) await insertUser(appSql, id);
  await appSql`INSERT INTO platform_admin (user_id) VALUES (${uPlatform})`;

  const t1 = await seedDemoTenant(appSql, {
    tenantId: tenant1,
    name: "Tenant 1",
    members: [{ userId: uOwner, roleKeys: ["owner"], defaultLocationCode: "MAIN" }],
  });
  mainLocationId = t1.locationIdsByCode.MAIN as string;
  branchLocationId = t1.locationIdsByCode.BR01 as string;

  // Tenant 2: exactly one location, no terminals — a clean slate for limits.
  const t2 = await seedDemoTenant(appSql, {
    tenantId: tenant2,
    name: "Tenant 2",
    locations: [{ code: "MAIN", name: "Main", receiptPrefix: "M2" }],
    terminals: [],
    members: [{ userId: uOwner2, roleKeys: ["owner"], defaultLocationCode: "MAIN" }],
  });
  t2MainLocationId = t2.locationIdsByCode.MAIN as string;

  ({ app } = await buildApp(configFor(customer.creds.roles.app.url), {
    extraRoutes: [priceLevelsProbe],
  }));
  await app.ready();
}, 90_000);

afterAll(async () => {
  await app?.close();
  await customer?.cleanup();
});

describe("demo mode (no licence installed)", () => {
  it("GET /licence reports demo mode with demo limits", async () => {
    const res = await req("GET", "/licence", { tenant: tenant1, user: uOwner });
    expect(res.statusCode).toBe(200);
    expect(res.json().source).toBe("demo");
    expect(res.json().installed).toBe(false);
    expect(res.json().limits).toEqual({ locations: 1, terminals: 2, users: 3 });
  });

  it("capabilities list pos-core + always-on, not price-levels", async () => {
    const res = await req("GET", "/me/capabilities", { tenant: tenant1, user: uOwner });
    expect(res.statusCode).toBe(200);
    expect(res.json().modules).toContain("pos-core");
    expect(res.json().modules).toContain("audit");
    expect(res.json().modules).not.toContain("price-levels");
    expect(res.json().serviceStatus).toBe("ok");
  });

  it("a platform admin's capabilities expose all permissions (matches /me/permissions)", async () => {
    const res = await req("GET", "/me/capabilities", { tenant: tenant1, user: uPlatform });
    expect(res.statusCode).toBe(200);
    expect(res.json().isPlatformAdmin).toBe(true);
    expect(res.json().permissions).toContain("roles.manage");
    expect(res.json().discountLimits.maxLinePpm).toBe(1_000_000);
  });

  it("an unlicensed module's route returns 403 module-not-licensed", async () => {
    const res = await req("GET", "/price-levels/_probe", { tenant: tenant1, user: uOwner });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("module-not-licensed");
  });
});

describe("licence install", () => {
  it("rejects a tampered licence (400)", async () => {
    const signed = licence({ modules: ["price-levels"] });
    const tampered = {
      ...signed,
      payload: { ...(signed.payload as object), customerId: "evil" },
    };
    const res = await req("POST", "/licence", {
      tenant: tenant1,
      user: uPlatform,
      payload: tampered,
    });
    expect(res.statusCode).toBe(400);
    expect(res.json().code).toBe("licence-invalid");
  });

  it("a non-platform owner cannot install (403)", async () => {
    const signed = licence({ modules: ["price-levels"] });
    const res = await req("POST", "/licence", { tenant: tenant1, user: uOwner, payload: signed });
    expect(res.statusCode).toBe(403);
  });

  it("a platform admin installs a valid licence", async () => {
    const signed = licence({
      modules: ["pos-core", "price-levels", "customers", "customer-credit"],
    });
    const res = await req("POST", "/licence", {
      tenant: tenant1,
      user: uPlatform,
      payload: signed,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().installed).toBe(true);
    expect(res.json().modules).toContain("price-levels");
  });

  it("now the module's route works and it appears in capabilities", async () => {
    const probe = await req("GET", "/price-levels/_probe", { tenant: tenant1, user: uOwner });
    expect(probe.statusCode).toBe(200);
    expect(probe.json().ok).toBe(true);
    const caps = await req("GET", "/me/capabilities", { tenant: tenant1, user: uOwner });
    expect(caps.json().modules).toContain("price-levels");
  });
});

describe("module enable / disable + dependencies", () => {
  it("disabling a module returns 403 on its routes and drops it from capabilities", async () => {
    const off = await req("POST", "/modules/price-levels/disable", {
      tenant: tenant1,
      user: uOwner,
    });
    expect(off.statusCode).toBe(200);
    expect(off.json().module.enabled).toBe(false);

    const probe = await req("GET", "/price-levels/_probe", { tenant: tenant1, user: uOwner });
    expect(probe.statusCode).toBe(403);
    expect(probe.json().code).toBe("module-disabled");

    const caps = await req("GET", "/me/capabilities", { tenant: tenant1, user: uOwner });
    expect(caps.json().modules).not.toContain("price-levels");

    const on = await req("POST", "/modules/price-levels/enable", { tenant: tenant1, user: uOwner });
    expect(on.statusCode).toBe(200);
    expect(on.json().module.enabled).toBe(true);
  });

  it("cannot disable a module another enabled module depends on (409)", async () => {
    const res = await req("POST", "/modules/customers/disable", { tenant: tenant1, user: uOwner });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("module-has-dependents");
  });

  it("enabling a module whose dependency is off fails clearly (409)", async () => {
    // Turn customer-credit off, then customers off, then try to re-enable credit.
    expect(
      (await req("POST", "/modules/customer-credit/disable", { tenant: tenant1, user: uOwner }))
        .statusCode,
    ).toBe(200);
    expect(
      (await req("POST", "/modules/customers/disable", { tenant: tenant1, user: uOwner }))
        .statusCode,
    ).toBe(200);

    const res = await req("POST", "/modules/customer-credit/enable", {
      tenant: tenant1,
      user: uOwner,
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("module-dependency-unmet");

    // Restore: customers first, then credit.
    expect(
      (await req("POST", "/modules/customers/enable", { tenant: tenant1, user: uOwner }))
        .statusCode,
    ).toBe(200);
    expect(
      (await req("POST", "/modules/customer-credit/enable", { tenant: tenant1, user: uOwner }))
        .statusCode,
    ).toBe(200);
  });

  it("an always-on module cannot be toggled (409)", async () => {
    const res = await req("POST", "/modules/audit/disable", { tenant: tenant1, user: uOwner });
    expect(res.statusCode).toBe(409);
    expect(res.json().code).toBe("module-always-on");
  });
});

describe("licence limits on create (phones count as terminals)", () => {
  beforeAll(async () => {
    const signed = licence({ limits: { locations: 1, terminals: 1, users: 5 } });
    const res = await req("POST", "/licence", {
      tenant: tenant2,
      user: uPlatform,
      payload: signed,
    });
    expect(res.statusCode).toBe(200);
  });

  it("a second location is refused (limit 1, one already seeded)", async () => {
    const res = await req("POST", "/tenancy/locations", {
      tenant: tenant2,
      user: uOwner2,
      payload: { code: "L2", name: "Second", receiptPrefix: "L2" },
    });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("licence-limit-exceeded");
  });

  it("a phone terminal uses the single terminal slot; the next is refused", async () => {
    const locId = t2MainLocationId;

    const phone = await req("POST", "/tenancy/terminals", {
      tenant: tenant2,
      user: uOwner2,
      payload: { locationId: locId, kind: "phone", code: "P1", name: "Phone" },
    });
    expect(phone.statusCode).toBe(201);

    const second = await req("POST", "/tenancy/terminals", {
      tenant: tenant2,
      user: uOwner2,
      payload: { locationId: locId, kind: "desktop", code: "D1", name: "Desktop" },
    });
    expect(second.statusCode).toBe(403);
    expect(second.json().code).toBe("licence-limit-exceeded");
  });
});

describe("settings hierarchy and validation", () => {
  it("resolves platform → tenant → location, most specific wins", async () => {
    // Platform defaults first.
    const def = await req("GET", "/settings/pos-core", { tenant: tenant1, user: uOwner });
    expect(def.json().values).toMatchObject({ cashRoundingMinor: 0, oversellAllow: false });

    // Tenant-scope override.
    expect(
      (
        await req("PUT", "/settings/pos-core", {
          tenant: tenant1,
          user: uOwner,
          payload: { scope: "tenant", values: { cashRoundingMinor: 100, oversellAllow: true } },
        })
      ).statusCode,
    ).toBe(200);

    // Location-scope override (deeper).
    expect(
      (
        await req("PUT", "/settings/pos-core", {
          tenant: tenant1,
          user: uOwner,
          payload: {
            scope: "location",
            scopeId: mainLocationId,
            values: { cashRoundingMinor: 50 },
          },
        })
      ).statusCode,
    ).toBe(200);

    // At MAIN: location wins for rounding, tenant's oversellAllow carries, flag default.
    const atMain = await req("GET", "/settings/pos-core", {
      tenant: tenant1,
      user: uOwner,
      location: mainLocationId,
    });
    expect(atMain.json().values).toMatchObject({
      cashRoundingMinor: 50,
      oversellAllow: true,
      oversellFlag: true,
    });

    // At BR01 (no location override): the tenant value applies.
    const atBranch = await req("GET", "/settings/pos-core", {
      tenant: tenant1,
      user: uOwner,
      location: branchLocationId,
    });
    expect(atBranch.json().values.cashRoundingMinor).toBe(100);
  });

  it("rejects an invalid setting by schema (422)", async () => {
    const res = await req("PUT", "/settings/batches-expiry", {
      tenant: tenant1,
      user: uOwner,
      payload: { scope: "tenant", values: { nearExpiryDays: 0 } },
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().code).toBe("validation");
  });

  it("capabilities reflect the resolved settings", async () => {
    const caps = await req("GET", "/me/capabilities", {
      tenant: tenant1,
      user: uOwner,
      location: mainLocationId,
    });
    expect(caps.json().settings["pos-core"]).toMatchObject({ cashRoundingMinor: 50 });
  });
});

describe("expired service period never blocks (only flags)", () => {
  it("flags support_expired but the module's routes still work", async () => {
    const signed = licence({
      modules: ["pos-core", "price-levels", "customers", "customer-credit"],
      serviceUntil: "2020-01-01T00:00:00.000Z",
    });
    const install = await req("POST", "/licence", {
      tenant: tenant1,
      user: uPlatform,
      payload: signed,
    });
    expect(install.statusCode).toBe(200);
    expect(install.json().serviceStatus).toBe("support_expired");

    // The licensed module's route still works — selling/features are never blocked.
    const probe = await req("GET", "/price-levels/_probe", { tenant: tenant1, user: uOwner });
    expect(probe.statusCode).toBe(200);

    const caps = await req("GET", "/me/capabilities", { tenant: tenant1, user: uOwner });
    expect(caps.json().serviceStatus).toBe("support_expired");
  });
});
