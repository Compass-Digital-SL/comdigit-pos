import { appRole, quoteIdent, readonlyRole } from "../names.js";
import type { Sql } from "../types.js";
import { type TenantTableMeta, tenantTableRegistry } from "./_helpers.js";

/**
 * The RLS / append-only / versioning layer that every {@link tenantTable}
 * inherits. These statements are applied by `migrate()` from the registry, so a
 * table never has to hand-write its own policy — and the generated isolation
 * suite independently verifies the result against the live catalog.
 *
 * Policy form note: the policy uses
 *   `tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid`
 * rather than the bare `current_setting('app.tenant_id')::uuid` shown in the
 * data-model doc. The `true` (missing_ok) and the NULLIF make an *unset* or
 * empty GUC resolve to NULL — so an unscoped query returns zero rows instead of
 * erroring. Same decision as ADR-0005 (tenant_id must equal the request's
 * tenant); this is its hardened implementation, confirmed in data-model.md.
 */

/** The shared per-DB infrastructure: the row_version sequence and its trigger function. */
export const ROW_VERSION_INFRA_SQL = /* sql */ `
CREATE SEQUENCE IF NOT EXISTS row_version_seq AS bigint START 1;

-- SECURITY DEFINER so nextval() runs as the owner (migrator): the app role
-- needs no privileges on the sequence, only INSERT/UPDATE on the table.
CREATE OR REPLACE FUNCTION set_row_version() RETURNS trigger
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog, public AS $$
BEGIN
  NEW.row_version := nextval('row_version_seq');
  IF TG_OP = 'UPDATE' THEN
    NEW.updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;
`;

/** The idempotent DDL that turns one registered table into a tenant-isolated, versioned table. */
export function tenantTableStatements(meta: TenantTableMeta, slug: string): string[] {
  const t = quoteIdent(meta.name);
  const app = quoteIdent(appRole(slug));
  const ro = quoteIdent(readonlyRole(slug));
  const guc = "NULLIF(current_setting('app.tenant_id', true), '')::uuid";

  const statements: string[] = [
    `ALTER TABLE ${t} ENABLE ROW LEVEL SECURITY`,
    `ALTER TABLE ${t} FORCE ROW LEVEL SECURITY`,
    `DROP POLICY IF EXISTS tenant_isolation ON ${t}`,
    `CREATE POLICY tenant_isolation ON ${t} ` +
      `USING (tenant_id = ${guc}) WITH CHECK (tenant_id = ${guc})`,
    `DROP TRIGGER IF EXISTS set_row_version ON ${t}`,
    `CREATE TRIGGER set_row_version BEFORE INSERT OR UPDATE ON ${t} ` +
      `FOR EACH ROW EXECUTE FUNCTION set_row_version()`,
    // Re-grant from a clean slate so flipping appendOnly is honoured on re-run.
    `REVOKE ALL ON ${t} FROM ${app}`,
    `REVOKE ALL ON ${t} FROM ${ro}`,
    `GRANT SELECT ON ${t} TO ${ro}`,
  ];

  if (meta.appendOnly) {
    // Ledger: insert + read only. No UPDATE, no DELETE for the app role, ever.
    statements.push(`GRANT SELECT, INSERT ON ${t} TO ${app}`);
  } else {
    statements.push(`GRANT SELECT, INSERT, UPDATE, DELETE ON ${t} TO ${app}`);
  }

  return statements;
}

/**
 * Apply the row_version infra and, for every table in the registry, its RLS
 * policy, trigger and grants. Run as the migrator role inside the customer DB.
 * Throws if a registered table is missing from the DB (schema/registry drift).
 */
export async function applyTenantPolicies(
  sql: Sql,
  slug: string,
  registry: TenantTableMeta[] = tenantTableRegistry,
): Promise<void> {
  await sql.unsafe(ROW_VERSION_INFRA_SQL);

  for (const meta of registry) {
    const exists = await sql`
      SELECT 1 FROM pg_catalog.pg_class c
      JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
      WHERE c.relname = ${meta.name} AND n.nspname = 'public' AND c.relkind = 'r'
    `;
    if (exists.length === 0) {
      throw new Error(
        `tenantTable(${JSON.stringify(meta.name)}) is registered but no such ` +
          "table exists in the database — add its CREATE TABLE migration.",
      );
    }
    for (const stmt of tenantTableStatements(meta, slug)) {
      await sql.unsafe(stmt);
    }
  }
}
