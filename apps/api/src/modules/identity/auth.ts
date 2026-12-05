import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { haveIBeenPwned, twoFactor } from "better-auth/plugins";
import { drizzle } from "drizzle-orm/postgres-js";
import type { Sql } from "postgres";
import { uuidv7 } from "uuidv7";
import type { AppConfig } from "../../config.js";
import type { EmailAdapter } from "../notifications/index.js";
import { hashPassword, verifyPassword } from "./argon2.js";
import { authSchema } from "./auth.schema.js";
import { resetPasswordEmail, verificationEmail } from "./templates.js";
import { TOKEN_TTL_SECONDS } from "./tokens.js";

/**
 * The Better Auth instance (ADR-0009). Runs inside the API, with its tables in
 * the customer's own database, and sends mail through the customer's own email
 * adapter. Configures: argon2id hashing (security.md), email verification and
 * password reset with ≤ 30-minute hashed-at-rest tokens, httpOnly/Secure/
 * SameSite session cookies with idle refresh, TOTP 2FA + encrypted recovery
 * codes with account lockout, a breached-password check (toggleable for offline
 * installs), and persisted login rate limiting with no user enumeration.
 *
 * The returned instance exposes `.handler` (a web-standard fetch handler mounted
 * at `basePath`) and `.api` (server-side calls used by the identity routes and
 * by request-identity resolution). The absolute session cap is enforced in
 * `context.ts`, since Better Auth's `expiresIn` is an idle (sliding) window.
 */
export type Auth = ReturnType<typeof createAuth>;

export interface CreateAuthDeps {
  config: AppConfig;
  /** postgres.js client (app role). Auth tables are RLS-free, so no tenant tx. */
  sql: Sql;
  email: EmailAdapter;
}

export function createAuth({ config, sql, email }: CreateAuthDeps) {
  const auth = config.auth;
  const db = drizzle(sql, { schema: authSchema });
  const expiryMinutes = Math.round(TOKEN_TTL_SECONDS / 60);

  return betterAuth({
    appName: auth.appName,
    secret: auth.secret,
    baseURL: auth.baseURL,
    basePath: auth.basePath,
    trustedOrigins: auth.trustedOrigins,
    database: drizzleAdapter(db, { provider: "pg", schema: authSchema }),

    advanced: {
      database: {
        // CLAUDE.md: IDs are UUIDv7. Better Auth stores them as text ids.
        generateId: () => uuidv7(),
      },
      useSecureCookies: config.isProduction,
      cookiePrefix: "comdigit",
      defaultCookieAttributes: {
        httpOnly: true,
        sameSite: "lax",
        secure: config.isProduction,
      },
    },

    emailAndPassword: {
      enabled: true,
      requireEmailVerification: true,
      minPasswordLength: auth.minPasswordLength,
      // Do not create a session until the email is verified.
      autoSignIn: false,
      resetPasswordTokenExpiresIn: TOKEN_TTL_SECONDS,
      // A password reset signs the user out everywhere (security.md session mgmt).
      revokeSessionsOnPasswordReset: true,
      password: { hash: hashPassword, verify: verifyPassword },
      sendResetPassword: async ({ user, url }) => {
        await email.send(
          resetPasswordEmail({
            appName: auth.appName,
            userName: user.name || user.email,
            to: user.email,
            url,
            expiryMinutes,
          }),
        );
      },
    },

    emailVerification: {
      sendOnSignUp: true,
      autoSignInAfterVerification: false,
      expiresIn: TOKEN_TTL_SECONDS,
      sendVerificationEmail: async ({ user, url }) => {
        await email.send(
          verificationEmail({
            appName: auth.appName,
            userName: user.name || user.email,
            to: user.email,
            url,
            expiryMinutes,
          }),
        );
      },
    },

    session: {
      // Idle (sliding) window; the absolute cap is enforced in context.ts.
      expiresIn: auth.sessionIdleTimeoutSeconds,
      updateAge: auth.sessionRefreshSeconds,
    },

    // Reset / verification token identifiers are stored SHA-256-hashed at rest.
    verification: { storeIdentifier: "hashed" },

    rateLimit: {
      enabled: true,
      // In-memory per the API process (single instance per customer cell). Login
      // throttling state is not persisted across restarts — acceptable for the
      // credential-stuffing defence here; see PROGRESS follow-up.
      storage: "memory",
      window: 60,
      max: 200,
      customRules: {
        // Credential-stuffing surfaces: strict per-IP ceilings (security.md).
        "/sign-in/email": { window: 60, max: 10 },
        "/forget-password": { window: 60, max: 5 },
        "/reset-password": { window: 60, max: 10 },
        "/two-factor/verify-totp": { window: 60, max: 10 },
        "/two-factor/verify-backup-code": { window: 60, max: 10 },
      },
    },

    plugins: [
      twoFactor({
        issuer: auth.totpIssuer,
        totpOptions: { digits: 6, period: 30 },
        // Recovery codes are stored encrypted, never in clear.
        backupCodeOptions: { storeBackupCodes: "encrypted" },
        // Account-level lockout after repeated failed 2FA (default threshold 10).
        accountLockout: { enabled: true },
      }),
      haveIBeenPwned({
        // Toggleable: offline installs disable the HIBP k-anonymity check.
        enabled: auth.breachedPasswordCheck,
        customPasswordCompromisedMessage:
          "This password has appeared in a known data breach. Please choose a different one.",
      }),
    ],
  });
}
