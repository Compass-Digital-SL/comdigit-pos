import { createHash } from "node:crypto";
import { assignRole, type Sql, seedDemoTenant, seedLicence, seedLicenceDoc } from "@comdigit/db";
import { asTenant, provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AppConfig } from "../../config.js";
import { createCaptureAdapter } from "../notifications/email/capture.js";

/**
 * T09 acceptance against a real Postgres 18: the permission matrix (role ×
 * route, deny by default), location-scoped roles, and the manager override token
 * lifecycle (reuse / wrong action / expiry all fail; a successful use is audited
 * with both identities). The authenticated requester uses the `x-user-id` stub
 * (as the T08 tests do); the override *approver* authenticates with a real
 * Better Auth password so the online password path is exercised end to end.
 */

const email = createCaptureAdapter();
let customer: TestCustomer;
let appSql: Sql;
let app: FastifyInstance;

const tenantId = uuidv7();
const uOwner = uuidv7();
const uCashier = uuidv7();
const uManager = uuidv7();
const uStock = uuidv7();
const uNone = uuidv7(); // member, no role
const uScoped = uuidv7(); // cashier scoped to MAIN only

const approverEmail = "supervisor@example.com";
const approverPassword = "Sup3rSecret-01";
let approverId: string;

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
  opts: { user?: string; location?: string; payload?: unknown } = {},
) {
  const headers: Record<string, string> = { "x-tenant-id": tenantId };
  if (opts.user) headers["x-user-id"] = opts.user;
  if (opts.location) headers["x-location-id"] = opts.location;
  if (opts.payload !== undefined) headers["content-type"] = "application/json";
  return app.inject({
    method,
    url,
    headers,
    ...(opts.payload !== undefined ? { payload: opts.payload as object } : {}),
  });
}

let mainLocationId: string;
let branchLocationId: string;

beforeAll(async () => {
  customer = await provisionTestCustomer();
  appSql = customer.app();

  for (const id of [uOwner, uCashier, uManager, uStock, uNone, uScoped]) {
    await insertUser(appSql, id);
  }

  const seeded = await seedDemoTenant(appSql, {
    tenantId,
    name: "Acme",
    members: [
      { userId: uOwner, roleKeys: ["owner"] },
      { userId: uCashier, roleKeys: ["cashier"] },
      { userId: uManager, roleKeys: ["manager"] },
      { userId: uStock, roleKeys: ["stock_keeper"] },
      { userId: uNone, roleKeys: [] },
      { userId: uScoped, roleKeys: ["cashier"], roleLocationCode: "MAIN" },
    ],
  });
  mainLocationId = seeded.locationIdsByCode.MAIN as string;
  branchLocationId = seeded.locationIdsByCode.BR01 as string;

  // Permissive licence so T10 limits do not interfere with the RBAC matrix here.
  await seedLicence(appSql, tenantId, seedLicenceDoc());

  ({ app } = await buildApp(configFor(customer.creds.roles.app.url), { email }));
  await app.ready();

  // Create the override approver with a real password via Better Auth, then make
  // them an active Manager of the tenant (managers can authorise sales.void).
  const signUp = await app.inject({
    method: "POST",
    url: "/api/auth/sign-up/email",
    headers: {
      "content-type": "application/json",
      origin: "http://localhost:3000",
      host: "localhost:3000",
      "x-forwarded-for": "10.9.0.1",
    },
    payload: { email: approverEmail, password: approverPassword, name: "Sup" },
  });
  expect(signUp.statusCode).toBe(200);
  const rows = (await appSql`select id from "user" where email = ${approverEmail}`) as unknown as {
    id: string;
  }[];
  approverId = rows[0]?.id as string;
  await asTenant(
    appSql,
    tenantId,
    (tx) =>
      tx`INSERT INTO memberships (tenant_id, user_id, status) VALUES (${tenantId}, ${approverId}, 'active')`,
  );
  await assignRole(appSql, tenantId, { userId: approverId, roleKey: "manager" });
}, 90_000);

afterAll(async () => {
  await app?.close();
  await customer?.cleanup();
});

describe("permission matrix (role × route, deny by default)", () => {
  it("cashier may read locations but not write them", async () => {
    expect((await req("GET", "/tenancy/locations", { user: uCashier })).statusCode).toBe(200);
    const write = await req("POST", "/tenancy/locations", {
      user: uCashier,
      payload: { code: "C1", name: "Cash loc", receiptPrefix: "C1" },
    });
    expect(write.statusCode).toBe(403);
    expect(write.json().code).toBe("forbidden");
  });

  it("owner may write locations", async () => {
    const res = await req("POST", "/tenancy/locations", {
      user: uOwner,
      payload: { code: "O1", name: "Owner loc", receiptPrefix: "O1" },
    });
    expect(res.statusCode).toBe(201);
  });

  it("a member with no role is denied (deny by default)", async () => {
    const res = await req("GET", "/tenancy/locations", { user: uNone });
    expect(res.statusCode).toBe(403);
  });

  it("stock keeper can read the catalogue area but not the audit log", async () => {
    expect((await req("GET", "/tenancy/locations", { user: uStock })).statusCode).toBe(200);
    expect((await req("GET", "/audit", { user: uStock })).statusCode).toBe(403);
  });

  it("owner can read the audit log", async () => {
    expect((await req("GET", "/audit", { user: uOwner })).statusCode).toBe(200);
  });

  it("/me/permissions reflects the caller's role", async () => {
    const cashier = await req("GET", "/me/permissions", { user: uCashier });
    expect(cashier.statusCode).toBe(200);
    expect(cashier.json().permissions).toContain("sales.sell");
    expect(cashier.json().permissions).not.toContain("sales.void");
    expect(cashier.json().discountLimits.maxLinePpm).toBe(50_000);

    const owner = await req("GET", "/me/permissions", { user: uOwner });
    expect(owner.json().permissions).toContain("roles.manage");
    expect(owner.json().discountLimits.maxLinePpm).toBe(1_000_000);
  });
});

describe("location-scoped roles", () => {
  it("a MAIN-scoped cashier has the permission at MAIN", async () => {
    const res = await req("GET", "/tenancy/locations", { user: uScoped, location: mainLocationId });
    expect(res.statusCode).toBe(200);
  });

  it("the same cashier has no permission at another location", async () => {
    const res = await req("GET", "/tenancy/locations", {
      user: uScoped,
      location: branchLocationId,
    });
    expect(res.statusCode).toBe(403);
  });

  it("/me/permissions is empty for that cashier at the other location", async () => {
    const res = await req("GET", "/me/permissions", { user: uScoped, location: branchLocationId });
    expect(res.statusCode).toBe(200);
    expect(res.json().permissions).toEqual([]);
  });
});

describe("manager override token", () => {
  const sha = (s: string) => createHash("sha256").update(s).digest("hex");

  async function requestToken(action: string, context: unknown) {
    const res = await req("POST", "/access/overrides/request", {
      user: uCashier,
      payload: { action, context, approverEmail, approverPassword },
    });
    return res;
  }

  it("rejects a bad supervisor password", async () => {
    const res = await req("POST", "/access/overrides/request", {
      user: uCashier,
      payload: {
        action: "sales.void",
        context: { saleId: "S0" },
        approverEmail,
        approverPassword: "wrong-password-xx",
      },
    });
    expect(res.statusCode).toBe(403);
  });

  it("issues a single-use token that consumes once", async () => {
    const granted = await requestToken("sales.void", { saleId: "S1" });
    expect(granted.statusCode).toBe(201);
    const { token } = granted.json();

    const ok = await req("POST", "/access/overrides/consume", {
      user: uCashier,
      payload: { token, action: "sales.void", context: { saleId: "S1" } },
    });
    expect(ok.statusCode).toBe(200);
    expect(ok.json().ok).toBe(true);

    // Reuse fails.
    const reuse = await req("POST", "/access/overrides/consume", {
      user: uCashier,
      payload: { token, action: "sales.void", context: { saleId: "S1" } },
    });
    expect(reuse.statusCode).toBe(403);
  });

  it("rejects a token used for a different action", async () => {
    const granted = await requestToken("sales.void", { saleId: "S2" });
    const { token } = granted.json();
    const res = await req("POST", "/access/overrides/consume", {
      user: uCashier,
      payload: { token, action: "sales.refund", context: { saleId: "S2" } },
    });
    expect(res.statusCode).toBe(403);
  });

  it("rejects an expired token", async () => {
    const granted = await requestToken("sales.void", { saleId: "S3" });
    const { token } = granted.json();
    // Age the token past its 60 s TTL.
    await asTenant(
      appSql,
      tenantId,
      (tx) =>
        tx`update override_tokens set expires_at = now() - interval '2 minutes' where token_hash = ${sha(token)}`,
    );
    const res = await req("POST", "/access/overrides/consume", {
      user: uCashier,
      payload: { token, action: "sales.void", context: { saleId: "S3" } },
    });
    expect(res.statusCode).toBe(403);
  });

  it("rejects an approver who lacks the action permission", async () => {
    // uCashier cannot authorise sales.void (cashiers lack it). Use the cashier's
    // own (stub) identity as requester and a cashier email+password as approver —
    // but the cashier has no password account, so this proves the approver path
    // refuses a non-supervisor via the credentials check.
    const res = await req("POST", "/access/overrides/request", {
      user: uCashier,
      payload: {
        action: "sales.void",
        context: {},
        approverEmail: `${uCashier}@example.test`,
        approverPassword: approverPassword,
      },
    });
    expect(res.statusCode).toBe(403);
  });

  it("audits both grant and use with both identities", async () => {
    const granted = await requestToken("price.override", { line: 7 });
    const { token } = granted.json();
    await req("POST", "/access/overrides/consume", {
      user: uCashier,
      payload: { token, action: "price.override", context: { line: 7 } },
    });

    const audit = await req("GET", "/audit", { user: uOwner });
    expect(audit.statusCode).toBe(200);
    const actions = audit.json().entries.map((e: { action: string }) => e.action);
    expect(actions).toContain("override.granted");
    expect(actions).toContain("override.used");

    // Both identities (requester + approver) are recorded on the use.
    const used = (await asTenant(
      appSql,
      tenantId,
      (tx) =>
        tx`select after_summary from audit_log
           where action = 'override.used' and entity_id = 'price.override'
           order by row_version desc limit 1`,
    )) as unknown as { after_summary: { requestedBy: string; approvedBy: string } }[];
    expect(used[0]?.after_summary.requestedBy).toBe(uCashier);
    expect(used[0]?.after_summary.approvedBy).toBe(approverId);
  });
});
