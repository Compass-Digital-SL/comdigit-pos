import { COMPASS_LICENCE_PUBLIC_KEY } from "@comdigit/modules";
import { z } from "zod";

/**
 * Zod-validated runtime configuration (ADR-0016: validate all input, including
 * the environment). Nothing here is secret in the repo — real per-instance
 * secrets are generated at provisioning (ADR-0003/0016). The app's runtime role
 * is always `app_<slug>` (no BYPASSRLS, no DDL); see ADR-0005.
 */

const csv = (value: string): string[] =>
  value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);

/** An env flag: "true"/"1" ⇒ true, "false"/"0"/unset ⇒ the given default. */
const boolFlag = (def: boolean) =>
  z
    .enum(["true", "false", "1", "0"])
    .optional()
    .transform((v) => (v === undefined ? def : v === "true" || v === "1"));

const AUTH_SECRET_DEV_DEFAULT = "dev-only-auth-secret-change-me";

/** Email provider selector (T07). */
export const EmailProviderSchema = z.enum(["smtp", "resend", "brevo", "capture"]);

/** The process can run the HTTP API, the background worker, or both (ADR-0002). */
export const RoleSchema = z.enum(["api", "worker"]);
export type Role = z.infer<typeof RoleSchema>;

const EnvSchema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  /** Comma list: `api`, `worker`, or `api,worker` for a small single-process instance. */
  ROLE: z
    .string()
    .default("api")
    .transform((v) => csv(v))
    .pipe(z.array(RoleSchema).min(1)),
  HOST: z.string().default("0.0.0.0"),
  PORT: z.coerce.number().int().positive().max(65_535).default(3000),
  LOG_LEVEL: z.enum(["fatal", "error", "warn", "info", "debug", "trace", "silent"]).default("info"),

  /** Application DB role URL (`app_<slug>`). The ONLY database the API talks to. */
  DATABASE_URL: z.string().url(),
  /**
   * Connection pg-boss uses for its own queue schema. It needs schema-create
   * rights, so in a real instance this is the `migrator_<slug>` URL, never the
   * app role. Defaults to DATABASE_URL for local single-role dev.
   */
  PGBOSS_DATABASE_URL: z.string().url().optional(),

  /** Comma list of allowed CORS origins. Empty = same-origin only (no CORS). */
  CORS_ORIGINS: z
    .string()
    .default("")
    .transform((v) => csv(v)),
  /** Secret used to sign the CSRF cookie. Must be set in production. */
  COOKIE_SECRET: z.string().min(16).default("dev-only-cookie-secret-change-me"),

  /** Body size cap (bytes). */
  BODY_LIMIT: z.coerce.number().int().positive().default(1_048_576),

  // --- Tenancy (T08) ---
  /**
   * The single tenant this instance serves (instance config). On a Compass cell
   * each customer has its own DB and its own API container, so this is set and
   * the active tenant is fixed. Omitted on a shared/demo instance.
   */
  TENANT_ID: z.string().uuid().optional(),
  /**
   * Several tenants in one database (Compass demo/training/staging, a franchise
   * owner — ADR-0005). When true the active tenant comes from the request
   * (`x-tenant-id`; hostname mapping is a later refinement), not from TENANT_ID.
   */
  MULTI_TENANT: boolFlag(false),

  // --- Staff auth (Better Auth, T07) ---
  /** Better Auth signing secret. Must be set per instance in production. */
  AUTH_SECRET: z.string().min(16).default(AUTH_SECRET_DEV_DEFAULT),
  /** Public base URL the API is reached at (origin/CSRF checks, email links). */
  AUTH_BASE_URL: z.string().url().default("http://localhost:3000"),
  /** Base path Better Auth is mounted at. */
  AUTH_BASE_PATH: z.string().startsWith("/").default("/api/auth"),
  /** Extra origins allowed by Better Auth (beyond AUTH_BASE_URL). */
  AUTH_TRUSTED_ORIGINS: z
    .string()
    .default("")
    .transform((v) => csv(v)),
  /** Config flag: whether 2FA is required (enforcement per role is T09/T12). */
  AUTH_REQUIRE_2FA: boolFlag(false),
  /** TOTP issuer shown in authenticator apps. */
  AUTH_TOTP_ISSUER: z.string().default("COMDIGIT POS"),
  /** Breached-password (HIBP k-anonymity) check; disable for offline installs. */
  AUTH_BREACHED_PASSWORD_CHECK: boolFlag(true),
  /** Minimum password length (security.md: ≥ 10). */
  AUTH_MIN_PASSWORD_LENGTH: z.coerce.number().int().min(10).default(10),
  /** Idle (sliding) session timeout, seconds. Default 8 hours. */
  SESSION_IDLE_TIMEOUT: z.coerce.number().int().positive().default(28_800),
  /** Absolute session timeout, seconds (enforced in context.ts). Default 12 hours. */
  SESSION_ABSOLUTE_TIMEOUT: z.coerce.number().int().positive().default(43_200),
  /** How often an active session is refreshed, seconds. Default 1 hour. */
  SESSION_REFRESH_AGE: z.coerce.number().int().nonnegative().default(3_600),

  // --- Licensing (T10) ---
  /**
   * The Ed25519 public key used to verify an installed licence (PEM SPKI or a
   * raw 32-byte base64/base64url key). Defaults to the key embedded in
   * `@comdigit/modules`; a deployment may pin its own so Compass can rotate the
   * signing key without rebuilding the image.
   */
  LICENCE_PUBLIC_KEY: z.string().min(1).default(COMPASS_LICENCE_PUBLIC_KEY),

  // --- Email (T07) ---
  EMAIL_PROVIDER: EmailProviderSchema.default("smtp"),
  EMAIL_FROM: z.string().default("no-reply@comdigit.local"),
  SMTP_HOST: z.string().default("localhost"),
  SMTP_PORT: z.coerce.number().int().positive().max(65_535).default(1025),
  SMTP_SECURE: boolFlag(false),
  SMTP_USER: z.string().optional(),
  SMTP_PASS: z.string().optional(),
  RESEND_API_KEY: z.string().optional(),
  BREVO_API_KEY: z.string().optional(),
});

export type EnvInput = z.input<typeof EnvSchema>;

export type EmailProvider = z.infer<typeof EmailProviderSchema>;

/** Staff-auth (Better Auth) configuration slice. */
export interface AuthConfig {
  appName: string;
  secret: string;
  baseURL: string;
  basePath: string;
  trustedOrigins: string[];
  /** The `auth.require2fa` deliverable flag (enforced by role in T09/T12). */
  require2fa: boolean;
  totpIssuer: string;
  breachedPasswordCheck: boolean;
  minPasswordLength: number;
  sessionIdleTimeoutSeconds: number;
  sessionAbsoluteTimeoutSeconds: number;
  sessionRefreshSeconds: number;
}

/** Email-adapter configuration slice (shape consumed by createEmailAdapter). */
export interface EmailSettings {
  provider: EmailProvider;
  from: string;
  smtpHost: string;
  smtpPort: number;
  smtpSecure: boolean;
  smtpUser?: string | undefined;
  smtpPass?: string | undefined;
  resendApiKey?: string | undefined;
  brevoApiKey?: string | undefined;
}

export interface AppConfig {
  nodeEnv: "development" | "test" | "production";
  isProduction: boolean;
  roles: Role[];
  runsApi: boolean;
  runsWorker: boolean;
  host: string;
  port: number;
  logLevel: z.infer<typeof EnvSchema>["LOG_LEVEL"];
  databaseUrl: string;
  pgbossDatabaseUrl: string;
  corsOrigins: string[];
  cookieSecret: string;
  bodyLimit: number;
  auth: AuthConfig;
  email: EmailSettings;
  tenant: TenantConfig;
  /** Ed25519 public key material to verify installed licences (T10). */
  licencePublicKey: string;
}

/** Tenancy resolution configuration slice (T08). */
export interface TenantConfig {
  /** The fixed tenant this instance serves, or undefined on a shared instance. */
  tenantId: string | undefined;
  /** Several tenants in one database: resolve the active tenant per request. */
  multiTenant: boolean;
}

/**
 * Parse and validate configuration. Throws a readable aggregate error on a bad
 * environment so a misconfigured instance fails fast at boot, never at runtime.
 */
export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = EnvSchema.safeParse(env);
  if (!parsed.success) {
    const issues = parsed.error.issues
      .map((i) => `  - ${i.path.join(".") || "(root)"}: ${i.message}`)
      .join("\n");
    throw new Error(`Invalid API configuration:\n${issues}`);
  }
  const e = parsed.data;
  const roles = [...new Set(e.ROLE)];
  if (e.NODE_ENV === "production" && e.COOKIE_SECRET === "dev-only-cookie-secret-change-me") {
    throw new Error("COOKIE_SECRET must be set in production.");
  }
  if (e.NODE_ENV === "production" && e.AUTH_SECRET === AUTH_SECRET_DEV_DEFAULT) {
    throw new Error("AUTH_SECRET must be set in production.");
  }
  if (e.NODE_ENV === "production" && e.EMAIL_PROVIDER === "capture") {
    throw new Error("EMAIL_PROVIDER=capture is for tests only, not production.");
  }
  if (e.SESSION_ABSOLUTE_TIMEOUT < e.SESSION_IDLE_TIMEOUT) {
    throw new Error("SESSION_ABSOLUTE_TIMEOUT must be ≥ SESSION_IDLE_TIMEOUT.");
  }
  return {
    nodeEnv: e.NODE_ENV,
    isProduction: e.NODE_ENV === "production",
    roles,
    runsApi: roles.includes("api"),
    runsWorker: roles.includes("worker"),
    host: e.HOST,
    port: e.PORT,
    logLevel: e.LOG_LEVEL,
    databaseUrl: e.DATABASE_URL,
    pgbossDatabaseUrl: e.PGBOSS_DATABASE_URL ?? e.DATABASE_URL,
    corsOrigins: e.CORS_ORIGINS,
    cookieSecret: e.COOKIE_SECRET,
    bodyLimit: e.BODY_LIMIT,
    auth: {
      appName: "COMDIGIT POS",
      secret: e.AUTH_SECRET,
      baseURL: e.AUTH_BASE_URL,
      basePath: e.AUTH_BASE_PATH,
      // The base URL is always a trusted origin; extras are added via env.
      trustedOrigins: [...new Set([e.AUTH_BASE_URL, ...e.AUTH_TRUSTED_ORIGINS])],
      require2fa: e.AUTH_REQUIRE_2FA,
      totpIssuer: e.AUTH_TOTP_ISSUER,
      breachedPasswordCheck: e.AUTH_BREACHED_PASSWORD_CHECK,
      minPasswordLength: e.AUTH_MIN_PASSWORD_LENGTH,
      sessionIdleTimeoutSeconds: e.SESSION_IDLE_TIMEOUT,
      sessionAbsoluteTimeoutSeconds: e.SESSION_ABSOLUTE_TIMEOUT,
      sessionRefreshSeconds: e.SESSION_REFRESH_AGE,
    },
    email: {
      provider: e.EMAIL_PROVIDER,
      from: e.EMAIL_FROM,
      smtpHost: e.SMTP_HOST,
      smtpPort: e.SMTP_PORT,
      smtpSecure: e.SMTP_SECURE,
      smtpUser: e.SMTP_USER,
      smtpPass: e.SMTP_PASS,
      resendApiKey: e.RESEND_API_KEY,
      brevoApiKey: e.BREVO_API_KEY,
    },
    tenant: {
      tenantId: e.TENANT_ID,
      multiTenant: e.MULTI_TENANT,
    },
    licencePublicKey: e.LICENCE_PUBLIC_KEY,
  };
}
