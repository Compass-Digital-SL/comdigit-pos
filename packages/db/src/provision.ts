import { randomBytes } from "node:crypto";
import { openSql, type Sql } from "./client.js";
import { type AdminConnection, adminConnection, roleUrl } from "./env.js";
import { appRole, dbName, migratorRole, quoteIdent, readonlyRole } from "./names.js";

/**
 * Per-customer database and role provisioning (ADR-0003 isolation, ADR-0005 roles).
 *
 * Each customer gets its own database `db_<slug>` owned by `migrator_<slug>`,
 * with three login roles:
 *   - `migrator_<slug>`  owns the schema, runs migrations (DDL).
 *   - `app_<slug>`       the application role: NO BYPASSRLS, NO DDL, CONNECT to
 *                        its own DB only.
 *   - `readonly_<slug>`  reports and exports: SELECT only.
 * `CONNECT` is revoked from `PUBLIC`, so a role from one customer cannot even
 * connect to another customer's database.
 */

export interface CustomerCredentials {
  slug: string;
  database: string;
  roles: {
    migrator: { role: string; password: string; url: string };
    app: { role: string; password: string; url: string };
    readonly: { role: string; password: string; url: string };
  };
}

function genPassword(): string {
  // 32 hex chars — safe to interpolate into DDL (only [0-9a-f]).
  return randomBytes(16).toString("hex");
}

/** DDL that locks a login role to the least-privilege application profile. */
function appRoleAttrs(password: string): string {
  return `LOGIN PASSWORD '${password}' NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS NOINHERIT`;
}

/**
 * Create the roles and database for a customer, revoke PUBLIC access and set the
 * least-privilege schema grants. Idempotent-ish for tests: pass `dropFirst` to
 * tear down any leftover from a previous run.
 */
export async function createCustomerDatabase(
  slug: string,
  opts: { admin?: AdminConnection; dropFirst?: boolean } = {},
): Promise<CustomerCredentials> {
  const admin = opts.admin ?? adminConnection();
  const database = dbName(slug);
  const mig = migratorRole(slug);
  const app = appRole(slug);
  const ro = readonlyRole(slug);

  const migPw = genPassword();
  const appPw = genPassword();
  const roPw = genPassword();

  const maintenance = openSql(
    roleUrl(admin, admin.user, admin.password, admin.database),
    // The admin connection authenticates with the superuser password.
    { user: admin.user, password: admin.password },
  );

  try {
    if (opts.dropFirst) {
      await dropCustomerDatabase(slug, { admin, sql: maintenance });
    }

    // 1. Roles. migrator owns the schema (and so can run DDL); app/readonly are
    //    locked down. The DB is created by the admin connection below, so the
    //    migrator needs no CREATEDB — keep it least-privilege.
    await maintenance.unsafe(
      `CREATE ROLE ${quoteIdent(mig)} LOGIN PASSWORD '${migPw}' ` +
        `NOSUPERUSER NOCREATEDB NOCREATEROLE NOBYPASSRLS`,
    );
    await maintenance.unsafe(`CREATE ROLE ${quoteIdent(app)} ${appRoleAttrs(appPw)}`);
    await maintenance.unsafe(`CREATE ROLE ${quoteIdent(ro)} ${appRoleAttrs(roPw)}`);

    // 2. Database owned by the migrator.
    await maintenance.unsafe(`CREATE DATABASE ${quoteIdent(database)} OWNER ${quoteIdent(mig)}`);

    // 3. No customer DB is reachable by PUBLIC — only this customer's roles.
    await maintenance.unsafe(`REVOKE CONNECT ON DATABASE ${quoteIdent(database)} FROM PUBLIC`);
    await maintenance.unsafe(
      `GRANT CONNECT ON DATABASE ${quoteIdent(database)} TO ` +
        `${quoteIdent(mig)}, ${quoteIdent(app)}, ${quoteIdent(ro)}`,
    );
  } finally {
    await maintenance.end();
  }

  // 4. Inside the new DB, set least-privilege schema grants (as the DB owner / migrator).
  const inDb = openSql(roleUrl(admin, admin.user, admin.password, database), {
    user: admin.user,
    password: admin.password,
  });
  try {
    // public schema is owned by the DB owner (migrator) on PG15+. Lock it down.
    await inDb.unsafe("REVOKE ALL ON SCHEMA public FROM PUBLIC");
    await inDb.unsafe(`ALTER SCHEMA public OWNER TO ${quoteIdent(mig)}`);
    await inDb.unsafe(`GRANT ALL ON SCHEMA public TO ${quoteIdent(mig)}`);
    // app/readonly may use the schema but NOT create objects in it (no DDL).
    await inDb.unsafe(`GRANT USAGE ON SCHEMA public TO ${quoteIdent(app)}, ${quoteIdent(ro)}`);
    // Per-table grants are applied by migrate()/applyTenantPolicies; default
    // privileges here catch anything created directly by the migrator later.
    await inDb.unsafe(
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${quoteIdent(mig)} IN SCHEMA public ` +
        `GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO ${quoteIdent(app)}`,
    );
    await inDb.unsafe(
      `ALTER DEFAULT PRIVILEGES FOR ROLE ${quoteIdent(mig)} IN SCHEMA public ` +
        `GRANT SELECT ON TABLES TO ${quoteIdent(ro)}`,
    );
  } finally {
    await inDb.end();
  }

  return {
    slug,
    database,
    roles: {
      migrator: { role: mig, password: migPw, url: roleUrl(admin, mig, migPw, database) },
      app: { role: app, password: appPw, url: roleUrl(admin, app, appPw, database) },
      readonly: { role: ro, password: roPw, url: roleUrl(admin, ro, roPw, database) },
    },
  };
}

/**
 * Mark the functions the catalogue's trigram search relies on as LEAKPROOF, so
 * the GIN index on `products.search_text` is usable under FORCE ROW LEVEL
 * SECURITY (T13). This is a **superuser** action (only a superuser may set
 * LEAKPROOF), so it runs on the admin connection **after** migrate() has created
 * `immutable_unaccent`, not inside a migrator-run migration.
 *
 * Both functions are pure pattern/normalisation routines that raise no
 * argument-dependent errors, so asserting leakproofness is safe:
 *   - `immutable_unaccent(text)` — our IMMUTABLE unaccent wrapper (0009);
 *   - `pg_catalog.textlike(text, text)` — the `~~` (LIKE) operator's function,
 *     which the search uses against the lower+unaccented `search_text` column.
 *
 * Idempotent and safe to re-run. `adminUrl` must authenticate as a superuser and
 * point at the customer database.
 */
export async function applySearchLeakproof(
  adminUrl: string,
  admin: AdminConnection,
): Promise<void> {
  const sql = openSql(adminUrl, { user: admin.user, password: admin.password });
  try {
    await sql.unsafe("ALTER FUNCTION immutable_unaccent(text) LEAKPROOF");
    await sql.unsafe("ALTER FUNCTION pg_catalog.textlike(text, text) LEAKPROOF");
  } finally {
    await sql.end();
  }
}

/**
 * Drop a customer's database and roles. **Tests only** — production data is
 * never dropped (CLAUDE.md). Uses DROP DATABASE … WITH FORCE (PG13+) to evict
 * live connections.
 */
export async function dropCustomerDatabase(
  slug: string,
  opts: { admin?: AdminConnection; sql?: Sql } = {},
): Promise<void> {
  const admin = opts.admin ?? adminConnection();
  const database = dbName(slug);
  const sql =
    opts.sql ??
    openSql(roleUrl(admin, admin.user, admin.password, admin.database), {
      user: admin.user,
      password: admin.password,
    });
  try {
    await sql.unsafe(`DROP DATABASE IF EXISTS ${quoteIdent(database)} WITH (FORCE)`);
    await sql.unsafe(`DROP ROLE IF EXISTS ${quoteIdent(appRole(slug))}`);
    await sql.unsafe(`DROP ROLE IF EXISTS ${quoteIdent(readonlyRole(slug))}`);
    await sql.unsafe(`DROP ROLE IF EXISTS ${quoteIdent(migratorRole(slug))}`);
  } finally {
    if (!opts.sql) await sql.end();
  }
}
