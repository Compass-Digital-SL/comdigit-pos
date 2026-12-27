import { type Sql, seedDemoTenant, seedLicence, seedLicenceDoc } from "@comdigit/db";
import { provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import type { AppConfig } from "./config.js";
import type { AnyRouteDef } from "./registry/define-route.js";
import { allRoutes } from "./routes.js";
import { headerIdentity, insertUser, testConfig } from "./test-support.js";

/**
 * Every registry route needs a verified session unless it is on the reviewed
 * public list, and a client header can never say who the caller is. Runs the
 * real pipeline with no `testIdentity` seam, in production mode and in test mode.
 */

/**
 * The reviewed public list. Adding a route here is a security decision.
 * The `/sync/v1/*` device endpoints carry no staff session: a terminal
 * authenticates with its device credential (pairing code / refresh token / Bearer
 * access token), verified inside each handler (T20, sync-protocol §2).
 */
const PUBLIC_ROUTES = [
  "POST /invitations/accept",
  "POST /sync/v1/enrol",
  "POST /sync/v1/token",
  "GET /sync/v1/snapshot",
  "GET /sync/v1/pull",
  "POST /sync/v1/push",
  "POST /sync/v1/health",
  "GET /sync/v1/config",
];

const tenantId = uuidv7();
const owner = uuidv7();
const cashierEmail = "cashier@example.com";
const password = "Sup3rSecret-01";

let customer: TestCustomer;
let sql: Sql;
const apps: Record<"production" | "test", FastifyInstance> = {} as never;

const name = (r: AnyRouteDef) => `${r.method} ${r.url}`;
const concrete = (url: string) => url.replace(/:[A-Za-z]+/g, () => uuidv7());

function production(config: AppConfig): AppConfig {
  return { ...config, nodeEnv: "production", isProduction: true };
}

beforeAll(async () => {
  customer = await provisionTestCustomer();
  sql = customer.app();
  await insertUser(sql, owner);

  const base = testConfig(customer.creds.roles.app.url);
  const config: AppConfig = { ...base, tenant: { tenantId, multiTenant: false } };
  ({ app: apps.test } = await buildApp(config));
  ({ app: apps.production } = await buildApp(production(config)));
  await Promise.all([apps.test.ready(), apps.production.ready()]);

  // A real account, so one test can present a genuine session cookie.
  const signUp = await apps.test.inject({
    method: "POST",
    url: "/api/auth/sign-up/email",
    headers: { origin: "http://localhost:3000", host: "localhost:3000" },
    payload: { email: cashierEmail, password, name: "Cashier" },
  });
  expect(signUp.statusCode).toBe(200);
  const [row] = (await sql`
    update "user" set email_verified = true where email = ${cashierEmail} returning id
  `) as unknown as { id: string }[];

  await seedDemoTenant(sql, {
    tenantId,
    name: "Acme",
    members: [
      { userId: owner, roleKeys: ["owner"] },
      { userId: row?.id as string, roleKeys: ["cashier"] },
    ],
  });
  await seedLicence(sql, tenantId, seedLicenceDoc());
}, 90_000);

afterAll(async () => {
  await Promise.all([apps.test?.close(), apps.production?.close()]);
  await customer?.cleanup();
});

describe("the public list", () => {
  it("is exactly the reviewed routes", () => {
    expect(allRoutes.filter((r) => r.public).map(name)).toEqual(PUBLIC_ROUTES);
  });
});

describe.each(["production", "test"] as const)("%s mode without a session", (mode) => {
  it.each([
    ["no identity at all", {}],
    ["an x-user-id header naming the owner", { "x-user-id": owner }],
  ])("refuses every non-public route given %s", async (_label, headers) => {
    const allowed: string[] = [];
    for (const route of allRoutes) {
      if (PUBLIC_ROUTES.includes(name(route))) continue;
      const res = await apps[mode].inject({
        method: route.method,
        url: concrete(route.url),
        headers: headers as Record<string, string>,
        // A body that fails validation: the 401 must come first.
        ...(route.method === "GET" ? {} : { payload: { unexpected: true } }),
      });
      if (res.statusCode !== 401 || res.json().code !== "unauthorized") {
        allowed.push(`${name(route)} -> ${res.statusCode}`);
      }
    }
    expect(allowed).toEqual([]);
  });

  it("still lets an invitee reach the accept route", async () => {
    const res = await apps[mode].inject({
      method: "POST",
      url: "/invitations/accept",
      payload: { token: "x".repeat(43), name: "New Person", password },
    });
    expect([400, 404, 409, 410]).toContain(res.statusCode);
  });
});

describe("x-user-id beside a real session", () => {
  it("never changes who the caller is", async () => {
    const app = apps.production;
    const signIn = await app.inject({
      method: "POST",
      url: "/api/auth/sign-in/email",
      headers: { origin: "http://localhost:3000", host: "localhost:3000" },
      payload: { email: cashierEmail, password },
    });
    expect(signIn.statusCode).toBe(200);
    const cookie = signIn.cookies.map((c) => `${c.name}=${c.value}`).join("; ");
    const headers = { cookie, "x-user-id": owner };

    const own = await app.inject({ method: "GET", url: "/tenancy/locations", headers });
    expect(own.statusCode).toBe(200);
    // Owner-only: allowed only if the header had won.
    const audit = await app.inject({ method: "GET", url: "/audit", headers });
    expect(audit.statusCode).toBe(403);
  });
});

describe("the test identity seam", () => {
  it("cannot be enabled in production mode", async () => {
    const config = production(testConfig(customer.creds.roles.app.url));
    await expect(buildApp(config, { testIdentity: headerIdentity })).rejects.toThrow(/production/);
  });
});
