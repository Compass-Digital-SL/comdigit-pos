import { type Sql, seedDemoTenant, seedLicence, seedLicenceDoc } from "@comdigit/db";
import { asTenant, provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AppConfig } from "../../config.js";
import { headerIdentity } from "../../test-support.js";
import { type CaptureAdapter, createCaptureAdapter } from "../notifications/email/capture.js";

/**
 * T12 acceptance against a real Postgres 18: email invitations (sign-up only via
 * the link; the link expires), deactivation (revokes sessions + POS PINs), the
 * privilege-escalation guard (a caller may not grant permissions they do not
 * hold), and 2FA-by-role enforcement. The authenticated requester uses the
 * `x-user-id` test identity (as the T08/T09 tests do); the invitee's account is created
 * through the real accept flow (Better Auth sign-up).
 */

const email: CaptureAdapter = createCaptureAdapter();
let customer: TestCustomer;
let appSql: Sql;
let app: FastifyInstance;
let app2fa: FastifyInstance;

const tenantId = uuidv7();
const uOwner = uuidv7();
const uLimited = uuidv7(); // custom "desk admin": users.manage + roles.manage + sales.sell
const uVictim = uuidv7(); // deactivation target

function configFor(databaseUrl: string, require2fa = false): AppConfig {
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
      require2fa,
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
  method: "GET" | "POST" | "PUT" | "DELETE",
  url: string,
  opts: { user?: string; payload?: unknown; instance?: FastifyInstance } = {},
) {
  const headers: Record<string, string> = { "x-tenant-id": tenantId };
  if (opts.user) headers["x-user-id"] = opts.user;
  if (opts.payload !== undefined) headers["content-type"] = "application/json";
  return (opts.instance ?? app).inject({
    method,
    url,
    headers,
    ...(opts.payload !== undefined ? { payload: opts.payload as object } : {}),
  });
}

let roleIdByKey: Record<string, string> = {};

beforeAll(async () => {
  customer = await provisionTestCustomer();
  appSql = customer.app();
  for (const id of [uOwner, uLimited, uVictim]) await insertUser(appSql, id);

  await seedDemoTenant(appSql, {
    tenantId,
    name: "Acme",
    members: [
      { userId: uOwner, roleKeys: ["owner"] },
      { userId: uLimited, roleKeys: [] },
      { userId: uVictim, roleKeys: ["cashier"] },
    ],
  });
  await seedLicence(appSql, tenantId, seedLicenceDoc());

  const roles = (await asTenant(
    appSql,
    tenantId,
    (tx) => tx`select id, key from roles`,
  )) as unknown as { id: string; key: string }[];
  roleIdByKey = Object.fromEntries(roles.map((r) => [r.key, r.id]));

  ({ app } = await buildApp(configFor(customer.creds.roles.app.url), {
    email,
    testIdentity: headerIdentity,
  }));
  await app.ready();
  ({ app: app2fa } = await buildApp(configFor(customer.creds.roles.app.url, true), {
    email,
    testIdentity: headerIdentity,
  }));
  await app2fa.ready();

  // Give uLimited a custom role carrying users.manage + roles.manage + sales.sell.
  const created = await req("POST", "/roles", {
    user: uOwner,
    payload: {
      key: "desk_admin",
      name: "Desk Admin",
      permissions: ["users.manage", "roles.manage", "sales.sell"],
      maxLinePpm: 0,
      maxOrderPpm: 0,
    },
  });
  expect(created.statusCode).toBe(201);
  const deskRoleId = created.json().id as string;
  roleIdByKey.desk_admin = deskRoleId;
  await assignRoleById(appSql, tenantId, uLimited, deskRoleId);
}, 120_000);

async function assignRoleById(sql: Sql, tid: string, userId: string, roleId: string) {
  await asTenant(
    sql,
    tid,
    (tx) =>
      tx`insert into role_assignments (tenant_id, user_id, role_id, location_id)
         values (${tid}, ${userId}, ${roleId}, null) on conflict do nothing`,
  );
}

afterAll(async () => {
  await app?.close();
  await app2fa?.close();
  await customer?.cleanup();
});

function tokenFromLastEmail(): string {
  const text = email.last()?.text ?? "";
  const m = text.match(/token=([A-Za-z0-9_-]+)/u);
  if (!m) throw new Error("no invite token in email");
  return m[1] as string;
}

describe("invitations", () => {
  it("invites by email, and sign-up works only through the link", async () => {
    email.clear();
    const invited = await req("POST", "/users/invite", {
      user: uOwner,
      payload: { email: "newbie@example.com", name: "Newbie", roleId: roleIdByKey.cashier },
    });
    expect(invited.statusCode).toBe(201);
    expect(invited.json().status).toBe("pending");
    const token = tokenFromLastEmail();

    // A bogus token cannot create an account.
    const bogus = await req("POST", "/invitations/accept", {
      payload: { token: "not-a-real-token", name: "X", password: "Sup3rSecret-01" },
    });
    expect(bogus.statusCode).toBe(400);

    // The real link creates the account and activates the membership.
    const accepted = await req("POST", "/invitations/accept", {
      payload: { token, name: "Newbie", password: "Sup3rSecret-01" },
    });
    expect(accepted.statusCode).toBe(201);
    const newUserId = accepted.json().userId as string;

    const perms = await req("GET", "/me/permissions", { user: newUserId });
    expect(perms.statusCode).toBe(200);
    expect(perms.json().permissions).toContain("sales.sell");
  });

  it("rejects an expired invitation link", async () => {
    email.clear();
    await req("POST", "/users/invite", {
      user: uOwner,
      payload: { email: "late@example.com", roleId: roleIdByKey.cashier },
    });
    const token = tokenFromLastEmail();
    await asTenant(
      appSql,
      tenantId,
      (tx) =>
        tx`update invitations set expires_at = now() - interval '1 day'
           where lower(email) = 'late@example.com' and status = 'pending'`,
    );
    const res = await req("POST", "/invitations/accept", {
      payload: { token, name: "Late", password: "Sup3rSecret-01" },
    });
    expect(res.statusCode).toBe(400);
  });
});

describe("deactivation", () => {
  it("revokes sessions and POS PINs when a user is deactivated", async () => {
    // Set a PIN and seed a live session for the victim.
    expect(
      (await req("POST", `/users/${uVictim}/pin`, { user: uOwner, payload: { pin: "4321" } }))
        .statusCode,
    ).toBe(200);
    await appSql`
      INSERT INTO "session" (id, token, user_id, expires_at)
      VALUES (${uuidv7()}, ${`tok-${uVictim}`}, ${uVictim}, now() + interval '1 day')
    `;

    const res = await req("POST", `/users/${uVictim}/status`, {
      user: uOwner,
      payload: { status: "revoked" },
    });
    expect(res.statusCode).toBe(200);
    expect(res.json().status).toBe("revoked");

    const sessions = (await appSql`
      select 1 from "session" where user_id = ${uVictim}
    `) as unknown as unknown[];
    expect(sessions.length).toBe(0);
    const pins = (await asTenant(
      appSql,
      tenantId,
      (tx) => tx`select status from user_pins where user_id = ${uVictim}`,
    )) as unknown as { status: string }[];
    expect(pins[0]?.status).toBe("revoked");
  });
});

describe("privilege escalation", () => {
  it("a desk admin cannot grant permissions they do not hold (role create)", async () => {
    const res = await req("POST", "/roles", {
      user: uLimited,
      payload: {
        key: "sneaky",
        name: "Sneaky",
        permissions: ["pharmacy.dispense_rx"],
        maxLinePpm: 0,
        maxOrderPpm: 0,
      },
    });
    expect(res.statusCode).toBe(403);
  });

  it("a desk admin can create a role within their own permissions", async () => {
    const res = await req("POST", "/roles", {
      user: uLimited,
      payload: {
        key: "seller",
        name: "Seller",
        permissions: ["sales.sell"],
        maxLinePpm: 0,
        maxOrderPpm: 0,
      },
    });
    expect(res.statusCode).toBe(201);
  });

  it("a desk admin cannot invite with a role carrying permissions they lack", async () => {
    const res = await req("POST", "/users/invite", {
      user: uLimited,
      payload: { email: "escalate@example.com", roleId: roleIdByKey.owner },
    });
    expect(res.statusCode).toBe(403);
  });
});

describe("2FA-by-role enforcement", () => {
  it("blocks an owner without 2FA on a gated route, but allows self-service", async () => {
    const gated = await req("GET", "/users", { user: uOwner, instance: app2fa });
    expect(gated.statusCode).toBe(403);
    expect(gated.json().code).toBe("two_factor_required");

    const selfService = await req("GET", "/me/permissions", { user: uOwner, instance: app2fa });
    expect(selfService.statusCode).toBe(200);
  });
});
