/**
 * Per-customer secret generation (security.md: "Per-customer secrets generated
 * at provisioning; stored root-only on the server").
 *
 * Secrets are generated on the cell at provisioning/rotation time, never in CI
 * and never committed. They are written root-only (mode 0600, see `commands`)
 * and sealed-exported to the Compass ops vault (disaster-recovery.md).
 *
 * All randomness comes from `crypto.randomBytes` (CSPRNG). No third-party deps.
 */
import { randomBytes } from "node:crypto";

/** A customer slug: lowercase letters, digits and hyphens; used in DB/role names. */
export const SLUG_RE = /^[a-z][a-z0-9-]{1,38}[a-z0-9]$/;

export function assertSlug(slug: string): void {
  if (!SLUG_RE.test(slug)) {
    throw new Error(
      `invalid customer slug "${slug}": must match ${SLUG_RE.source} (lowercase, 3-40 chars)`,
    );
  }
}

/** URL-safe token of `bytes` entropy (base64url, no padding). */
function token(bytes: number): string {
  return randomBytes(bytes).toString("base64url");
}

export interface CustomerSecrets {
  /** Password for the app login role `app_<slug>` (no BYPASSRLS, no DDL). */
  appDbPassword: string;
  /** Password for the DDL/migration role `migrator_<slug>`. */
  migratorDbPassword: string;
  /** Password for the read-only reporting role `readonly_<slug>`. */
  readonlyDbPassword: string;
  /** Fastify signed-cookie / session secret for this customer's API process. */
  sessionSecret: string;
  /** CSRF secret for this customer's API process. */
  csrfSecret: string;
}

/**
 * Generate a fresh, independent set of secrets for one customer. Each call
 * produces new values; callers must persist them atomically and never log them.
 */
export function generateCustomerSecrets(): CustomerSecrets {
  return {
    appDbPassword: token(24),
    migratorDbPassword: token(24),
    readonlyDbPassword: token(24),
    sessionSecret: token(32),
    csrfSecret: token(32),
  };
}

/** Postgres role names for a customer (ADR-0003 isolation). */
export function roleNames(slug: string): {
  database: string;
  app: string;
  migrator: string;
  readonly: string;
} {
  assertSlug(slug);
  return {
    database: `db_${slug}`,
    app: `app_${slug}`,
    migrator: `migrator_${slug}`,
    readonly: `readonly_${slug}`,
  };
}

/**
 * Render a customer's secrets as a root-only `.env` file body for the API/worker
 * container. Values are the generated secrets plus the connection string the API
 * uses (as the app role). Never written to a world-readable path.
 */
export function renderCustomerEnv(opts: {
  slug: string;
  secrets: CustomerSecrets;
  pgHost: string;
  pgPort: number;
}): string {
  const roles = roleNames(opts.slug);
  const { secrets } = opts;
  const appUrl = `postgres://${roles.app}:${secrets.appDbPassword}@${opts.pgHost}:${opts.pgPort}/${roles.database}`;
  const lines = [
    `# Generated for ${opts.slug} at provisioning. Root-only (0600). Do not commit.`,
    `DATABASE_URL=${appUrl}`,
    `COOKIE_SECRET=${secrets.sessionSecret}`,
    `CSRF_SECRET=${secrets.csrfSecret}`,
    "",
  ];
  return lines.join("\n");
}
