import { type Sql, seedDemoTenant, seedLicence, seedLicenceDoc } from "@comdigit/db";
import { provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AppConfig } from "../../config.js";

/**
 * T08 acceptance, against a real multi-tenant database (two tenants in one DB,
 * the ADR-0005 shared-DB path). The authenticated user is supplied through the
 * `x-user-id` stub (full session auth is T07/T09); the membership gate and RLS
 * behave identically either way. Covers: cross-tenant resource access returns
 * 404 (not 403); a user without an active membership is refused; a platform
 * admin is allowed; a terminal is tied to a same-tenant location; and a
 * location's receipt prefix is unique per tenant.
 */

let customer: TestCustomer;
let appSql: Sql;
let app: FastifyInstance;

const tenantA = uuidv7();
const tenantB = uuidv7();
const userA = uuidv7(); // active member of A
const userB = uuidv7(); // active member of B
const userNone = uuidv7(); // authenticated but no membership
const userPlatform = uuidv7(); // Compass platform admin

let locationAId: string;
let locationBId: string;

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
      secret: "test-only-auth-secret-abcdef",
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
    // Shared database: the active tenant is chosen per request (x-tenant-id).
    tenant: { tenantId: undefined, multiTenant: true },
    licencePublicKey: "u9DHFUpJHLdUZY7-f7Ssfqop7RTqnLdnlkVxA3mOV70",
  };
}

async function insertUser(sql: Sql, id: string): Promise<void> {
  await sql`
    INSERT INTO "user" (id, name, email, email_verified)
    VALUES (${id}, ${`u-${id}`}, ${`${id}@example.test`}, true)
  `;
}

function req(
  method: "GET" | "POST",
  url: string,
  opts: { tenant?: string; user?: string; payload?: unknown } = {},
) {
  const headers: Record<string, string> = {};
  if (opts.tenant) headers["x-tenant-id"] = opts.tenant;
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

  // Users must exist before memberships reference them.
  for (const id of [userA, userB, userNone, userPlatform]) await insertUser(appSql, id);
  await appSql`INSERT INTO platform_admin (user_id) VALUES (${userPlatform})`;

  // Two tenants in one database (the multi-tenant demo path).
  const a = await seedDemoTenant(appSql, {
    tenantId: tenantA,
    name: "Tenant A",
    members: [{ userId: userA, status: "active", defaultLocationCode: "MAIN" }],
  });
  const b = await seedDemoTenant(appSql, {
    tenantId: tenantB,
    name: "Tenant B",
    members: [{ userId: userB, status: "active", defaultLocationCode: "MAIN" }],
  });
  locationAId = a.locationIdsByCode.MAIN as string;
  locationBId = b.locationIdsByCode.MAIN as string;

  // Install a permissive licence for each tenant so the T10 licence limits do
  // not interfere with the T08 tenancy behaviour under test here.
  await seedLicence(appSql, tenantA, seedLicenceDoc());
  await seedLicence(appSql, tenantB, seedLicenceDoc());

  ({ app } = await buildApp(configFor(customer.creds.roles.app.url)));
  await app.ready();
}, 60_000);

afterAll(async () => {
  await app?.close();
  await customer?.cleanup();
});

describe("membership gate", () => {
  it("allows a member of the tenant", async () => {
    const res = await req("GET", "/tenancy/locations", { tenant: tenantA, user: userA });
    expect(res.statusCode).toBe(200);
    expect(res.json().locations.length).toBe(2);
  });

  it("refuses an authenticated user with no active membership (403)", async () => {
    const res = await req("GET", "/tenancy/locations", { tenant: tenantA, user: userNone });
    expect(res.statusCode).toBe(403);
    expect(res.json().code).toBe("forbidden");
  });

  it("refuses a user acting for a tenant they do not belong to (403)", async () => {
    const res = await req("GET", "/tenancy/locations", { tenant: tenantA, user: userB });
    expect(res.statusCode).toBe(403);
  });

  it("allows a Compass platform admin into any tenant", async () => {
    const res = await req("GET", "/tenancy/locations", { tenant: tenantB, user: userPlatform });
    expect(res.statusCode).toBe(200);
    expect(res.json().locations.length).toBe(2);
  });
});

describe("cross-tenant resource access", () => {
  it("a member of A gets 404 (not 403) on tenant B's location id", async () => {
    const res = await req("GET", `/tenancy/locations/${locationBId}`, {
      tenant: tenantA,
      user: userA,
    });
    expect(res.statusCode).toBe(404);
    expect(res.json().code).toBe("not-found");
  });

  it("a member sees their own tenant's location", async () => {
    const res = await req("GET", `/tenancy/locations/${locationAId}`, {
      tenant: tenantA,
      user: userA,
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().location.id).toBe(locationAId);
  });
});

describe("terminals are tied to a same-tenant location", () => {
  it("creates a terminal against the tenant's own location", async () => {
    const res = await req("POST", "/tenancy/terminals", {
      tenant: tenantA,
      user: userA,
      payload: { locationId: locationAId, kind: "desktop", code: "A-NEW-1", name: "New till" },
    });
    expect(res.statusCode).toBe(201);
    expect(res.json().terminal.locationId).toBe(locationAId);
  });

  it("rejects a terminal that references another tenant's location (400)", async () => {
    const res = await req("POST", "/tenancy/terminals", {
      tenant: tenantA,
      user: userA,
      payload: { locationId: locationBId, kind: "desktop", code: "A-NEW-2", name: "Bad till" },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("receipt prefix is unique per tenant", () => {
  it("rejects a duplicate receipt prefix within a tenant (409)", async () => {
    const first = await req("POST", "/tenancy/locations", {
      tenant: tenantA,
      user: userA,
      payload: { code: "A-L2", name: "Second", receiptPrefix: "DUP" },
    });
    expect(first.statusCode).toBe(201);

    const dup = await req("POST", "/tenancy/locations", {
      tenant: tenantA,
      user: userA,
      payload: { code: "A-L3", name: "Third", receiptPrefix: "DUP" },
    });
    expect(dup.statusCode).toBe(409);
    expect(dup.json().code).toBe("receipt-prefix-taken");
  });

  it("allows the same receipt prefix in a different tenant", async () => {
    const res = await req("POST", "/tenancy/locations", {
      tenant: tenantB,
      user: userB,
      payload: { code: "B-L2", name: "B second", receiptPrefix: "DUP" },
    });
    expect(res.statusCode).toBe(201);
  });
});
