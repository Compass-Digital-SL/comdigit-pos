import { type Sql, seedDemoTenant, seedLicence, seedLicenceDoc } from "@comdigit/db";
import { asTenant, provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AppConfig } from "../../config.js";
import { headerIdentity } from "../../test-support.js";
import { createCaptureAdapter } from "../notifications/email/capture.js";

/**
 * T12 acceptance against a real Postgres 18: support impersonation is impossible
 * without consent; with consent a Compass platform admin starts a session that
 * makes requests act as a tenant user while recording *both* identities on every
 * audit row; and the session auto-expires / can be ended. Consent is capped at
 * 4 h. The requester identity uses the `x-user-id` test identity (as T09 does); platform
 * staff are rows in `platform_admin`.
 */

const email = createCaptureAdapter();
let customer: TestCustomer;
let appSql: Sql;
let app: FastifyInstance;

const tenantId = uuidv7();
const uOwner = uuidv7(); // consent granter + impersonation target
const uStaff = uuidv7(); // a member to act upon while impersonating
const uPlatform = uuidv7(); // Compass platform admin (impersonator)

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
  opts: { user?: string; impToken?: string; payload?: unknown } = {},
) {
  const headers: Record<string, string> = { "x-tenant-id": tenantId };
  if (opts.user) headers["x-user-id"] = opts.user;
  if (opts.impToken) headers["x-impersonation-token"] = opts.impToken;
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
  for (const id of [uOwner, uStaff, uPlatform]) await insertUser(appSql, id);

  await seedDemoTenant(appSql, {
    tenantId,
    name: "Acme",
    members: [
      { userId: uOwner, roleKeys: ["owner"] },
      { userId: uStaff, roleKeys: ["cashier"] },
    ],
  });
  await seedLicence(appSql, tenantId, seedLicenceDoc());
  await appSql`INSERT INTO platform_admin (user_id) VALUES (${uPlatform})`;

  ({ app } = await buildApp(configFor(customer.creds.roles.app.url), {
    email,
    testIdentity: headerIdentity,
  }));
  await app.ready();
}, 120_000);

afterAll(async () => {
  await app?.close();
  await customer?.cleanup();
});

describe("support impersonation", () => {
  it("cannot start a session without consent", async () => {
    const res = await req("POST", "/impersonation/sessions", {
      user: uPlatform,
      payload: { targetUserId: uOwner },
    });
    expect(res.statusCode).toBe(403);
  });

  it("caps consent at four hours", async () => {
    const res = await req("POST", "/impersonation/consent", {
      user: uOwner,
      payload: { durationMinutes: 500, reason: "too long" },
    });
    expect(res.statusCode).toBe(400);
  });

  it("only platform staff can start a session", async () => {
    await req("POST", "/impersonation/consent", {
      user: uOwner,
      payload: { durationMinutes: 60 },
    });
    const res = await req("POST", "/impersonation/sessions", {
      user: uOwner,
      payload: { targetUserId: uOwner },
    });
    expect(res.statusCode).toBe(403);
  });

  it("records both identities on an impersonated action, then expires and ends", async () => {
    // Fresh consent, then a platform-staff session targeting the owner.
    await req("POST", "/impersonation/consent", {
      user: uOwner,
      payload: { durationMinutes: 60, reason: "support call #42" },
    });
    const started = await req("POST", "/impersonation/sessions", {
      user: uPlatform,
      payload: { targetUserId: uOwner },
    });
    expect(started.statusCode).toBe(201);
    const token = started.json().token as string;

    // Acting as the owner, the platform admin sets a staff PIN (an audited action).
    const pin = await req("POST", `/users/${uStaff}/pin`, {
      user: uPlatform,
      impToken: token,
      payload: { pin: "9999" },
    });
    expect(pin.statusCode).toBe(200);

    const rows = (await asTenant(
      appSql,
      tenantId,
      (tx) =>
        tx`select actor_user_id, impersonator_user_id from audit_log
           where action = 'users.pin_set' order by row_version desc limit 1`,
    )) as unknown as { actor_user_id: string; impersonator_user_id: string }[];
    expect(rows[0]?.actor_user_id).toBe(uOwner);
    expect(rows[0]?.impersonator_user_id).toBe(uPlatform);

    // The status route reflects the active impersonation (drives the banner).
    const status = await req("GET", "/impersonation/status", { user: uPlatform, impToken: token });
    expect(status.json()).toMatchObject({
      active: true,
      impersonatorUserId: uPlatform,
      targetUserId: uOwner,
    });

    // Auto-expiry: once the session is past its expiry, the token no longer acts.
    await asTenant(
      appSql,
      tenantId,
      (tx) =>
        tx`update impersonation_sessions set expires_at = now() - interval '1 minute'
           where token_hash is not null`,
    );
    const afterExpiry = await req("GET", "/impersonation/status", {
      user: uPlatform,
      impToken: token,
    });
    expect(afterExpiry.json().active).toBe(false);
  });

  it("ends the caller's live session on request", async () => {
    await req("POST", "/impersonation/consent", { user: uOwner, payload: { durationMinutes: 60 } });
    const started = await req("POST", "/impersonation/sessions", {
      user: uPlatform,
      payload: { targetUserId: uOwner },
    });
    const token = started.json().token as string;
    const ended = await req("POST", "/impersonation/sessions/end", { user: uPlatform });
    expect(ended.statusCode).toBe(200);
    const status = await req("GET", "/impersonation/status", { user: uPlatform, impToken: token });
    expect(status.json().active).toBe(false);
  });
});
