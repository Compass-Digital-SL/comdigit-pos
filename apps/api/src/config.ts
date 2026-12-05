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
});

export type EnvInput = z.input<typeof EnvSchema>;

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
  };
}
