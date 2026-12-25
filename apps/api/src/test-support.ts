import type { Sql } from "@comdigit/db";
import type { AppConfig } from "./config.js";
import type { TestIdentity } from "./context.js";

/**
 * Shared helpers for the API integration tests (`*.integration.test.ts`).
 * Not imported by runtime code.
 */

export interface TestConfigOptions {
  /** Shared database: the active tenant comes from `x-tenant-id` per request. */
  multiTenant?: boolean;
  /** Licence verify key; defaults to the embedded dev key. */
  licencePublicKey?: string;
}

/** A complete, valid `AppConfig` for an in-process test app on `databaseUrl`. */
export function testConfig(databaseUrl: string, opts: TestConfigOptions = {}): AppConfig {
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
      secret: "test-auth-secret-abcdef0123456789",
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
    tenant: { tenantId: undefined, multiTenant: opts.multiTenant ?? false },
    licencePublicKey: opts.licencePublicKey ?? "u9DHFUpJHLdUZY7-f7Ssfqop7RTqnLdnlkVxA3mOV70",
  };
}

/**
 * `testIdentity` for `buildApp`: act as the user named by `x-user-id`. The header
 * means nothing to an app built without this, and production refuses it.
 */
export const headerIdentity: TestIdentity = (request) => {
  const value = request.headers["x-user-id"];
  return Array.isArray(value) ? value[0] : value;
};

/** Insert a verified Better Auth user row with a deterministic email. */
export async function insertUser(sql: Sql, id: string): Promise<void> {
  await sql`
    INSERT INTO "user" (id, name, email, email_verified)
    VALUES (${id}, ${`u-${id}`}, ${`${id}@example.test`}, true)
  `;
}
