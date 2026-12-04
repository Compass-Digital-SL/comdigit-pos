/**
 * Connection configuration for the admin (superuser) role used by provisioning
 * and the test harness. The application itself never uses this — it connects as
 * `app_<slug>` with credentials minted by {@link provision}.
 *
 * Resolution order: explicit `DATABASE_ADMIN_URL`, then discrete `PG*` vars,
 * then local-dev defaults (docker-compose.dev.yml on :5432). Nothing here is a
 * production secret; real per-customer secrets are generated at provisioning
 * (ADR-0016).
 */

export interface AdminConnection {
  host: string;
  port: number;
  user: string;
  password: string;
  /** Maintenance database to connect to for CREATE/DROP DATABASE and role DDL. */
  database: string;
}

function fromUrl(url: string): AdminConnection {
  const u = new URL(url);
  return {
    host: u.hostname,
    port: u.port ? Number(u.port) : 5432,
    user: decodeURIComponent(u.username) || "postgres",
    password: decodeURIComponent(u.password) || "postgres",
    database: u.pathname.replace(/^\//, "") || "postgres",
  };
}

export function adminConnection(env: NodeJS.ProcessEnv = process.env): AdminConnection {
  if (env.DATABASE_ADMIN_URL) {
    return fromUrl(env.DATABASE_ADMIN_URL);
  }
  return {
    host: env.PGHOST ?? "localhost",
    port: env.PGPORT ? Number(env.PGPORT) : 5432,
    user: env.PGUSER ?? "postgres",
    password: env.PGPASSWORD ?? "postgres",
    database: env.PGDATABASE ?? "postgres",
  };
}

/** Build a role connection URL for a provisioned customer database. */
export function roleUrl(
  admin: AdminConnection,
  role: string,
  password: string,
  database: string,
): string {
  const auth = `${encodeURIComponent(role)}:${encodeURIComponent(password)}`;
  return `postgres://${auth}@${admin.host}:${admin.port}/${database}`;
}
