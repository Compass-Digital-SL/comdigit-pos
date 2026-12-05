import { uuidv7 } from "uuidv7";
import type { Sql } from "../client.js";
import { asTenant } from "./harness.js";

/**
 * Schemas the isolation scan ignores: Postgres' own, and `synthetic` (the
 * perf-data scratch schema, which is intentionally not tenant-isolated).
 */
const IGNORED_SCHEMAS = ["pg_catalog", "information_schema", "pg_toast", "synthetic"];

/**
 * The generated isolation suite. Instead of a hand-written assertion per table,
 * it introspects the live catalog for every table carrying a `tenant_id` column
 * and proves, for each, that FORCE RLS is on, a policy exists, and cross-tenant
 * reads/writes affect zero rows. Any new tenant table inherits these checks; a
 * table that ships without the helper (no RLS) fails them (ADR-0005).
 */

const STANDARD_COLUMNS = new Set(["id", "tenant_id", "created_at", "updated_at", "row_version"]);

export interface TenantTableInfo {
  name: string;
  rowSecurity: boolean;
  forceRowSecurity: boolean;
  policyCount: number;
  appCanUpdate: boolean;
  appCanDelete: boolean;
}

/** Every table with a `tenant_id` column (any non-system, non-perf schema), with its RLS facts. */
export async function collectTenantTables(
  sql: Sql,
  appRoleName: string,
): Promise<TenantTableInfo[]> {
  const rows = await sql<
    {
      name: string;
      rowsecurity: boolean;
      forcerowsecurity: boolean;
      policy_count: number;
      can_update: boolean;
      can_delete: boolean;
    }[]
  >`
    SELECT c.relname AS name,
           c.relrowsecurity AS rowsecurity,
           c.relforcerowsecurity AS forcerowsecurity,
           (SELECT count(*) FROM pg_catalog.pg_policy p WHERE p.polrelid = c.oid)::int AS policy_count,
           has_table_privilege(${appRoleName}, c.oid, 'UPDATE') AS can_update,
           has_table_privilege(${appRoleName}, c.oid, 'DELETE') AS can_delete
    FROM pg_catalog.pg_class c
    JOIN pg_catalog.pg_namespace n ON n.oid = c.relnamespace
    WHERE n.nspname <> ALL (${IGNORED_SCHEMAS})
      AND n.nspname NOT LIKE 'pg\\_%'
      AND c.relkind = 'r'
      AND EXISTS (
        SELECT 1 FROM pg_catalog.pg_attribute a
        WHERE a.attrelid = c.oid AND a.attname = 'tenant_id' AND NOT a.attisdropped
      )
    ORDER BY c.relname
  `;
  return rows.map((r) => ({
    name: r.name,
    rowSecurity: r.rowsecurity,
    forceRowSecurity: r.forcerowsecurity,
    policyCount: r.policy_count,
    appCanUpdate: r.can_update,
    appCanDelete: r.can_delete,
  }));
}

/** Throw if any tenant table is missing FORCE RLS or a policy. */
export function assertForceRls(tables: TenantTableInfo[]): void {
  if (tables.length === 0) {
    throw new Error("No tenant tables found — expected at least one (example_items).");
  }
  const bad = tables.filter((t) => !t.rowSecurity || !t.forceRowSecurity || t.policyCount < 1);
  if (bad.length > 0) {
    const detail = bad
      .map(
        (t) =>
          `${t.name} (rls=${t.rowSecurity}, force=${t.forceRowSecurity}, policies=${t.policyCount})`,
      )
      .join(", ");
    throw new Error(`Tenant table(s) without FORCE RLS + policy: ${detail}`);
  }
}

/** Build a probe row: tenant_id plus a dummy value for every NOT NULL column with no default. */
async function probeRow(
  sql: Sql,
  table: string,
  tenantId: string,
): Promise<Record<string, unknown>> {
  const cols = await sql<{ column_name: string; data_type: string }[]>`
    SELECT column_name, data_type
    FROM information_schema.columns
    WHERE table_schema = 'public' AND table_name = ${table}
      AND is_nullable = 'NO' AND column_default IS NULL
  `;
  const row: Record<string, unknown> = { tenant_id: tenantId };
  for (const c of cols) {
    if (STANDARD_COLUMNS.has(c.column_name)) continue;
    row[c.column_name] = dummyFor(c.data_type);
  }
  return row;
}

function dummyFor(dataType: string): unknown {
  if (dataType === "uuid") return uuidv7();
  if (dataType === "boolean") return false;
  if (/char|text/.test(dataType)) return "probe";
  if (/int|numeric|bigint|decimal|double|real/.test(dataType)) return 0;
  if (/timestamp|date/.test(dataType)) return new Date();
  return "probe";
}

export interface CrudIsolationReport {
  table: string;
  appendOnly: boolean;
  insertedForA: boolean;
  bSeesA: number;
  bUpdatedA: number | null;
  bDeletedA: number | null;
  crossTenantInsertRejected: boolean;
}

/**
 * For one table, prove cross-tenant isolation through the app role:
 *   - tenant A inserts a row;
 *   - tenant B cannot select it (0 rows) — and, for writable tables, cannot
 *     update or delete it (0 rows);
 *   - tenant B cannot insert a row carrying tenant A's id (WITH CHECK rejects).
 * For append-only tables, UPDATE/DELETE are skipped: the app role has no such
 * privilege, which is asserted separately against the registry.
 */
export async function runCrudIsolation(
  appSql: Sql,
  table: string,
  tenantA: string,
  tenantB: string,
  appendOnly: boolean,
): Promise<CrudIsolationReport> {
  const ident = appSql.unsafe(`"${table.replace(/"/g, '""')}"`);
  const row = await probeRow(appSql, table, tenantA);

  const inserted = await asTenant(appSql, tenantA, async (tx) => {
    const r = await tx`INSERT INTO ${ident} ${tx(row)} RETURNING id`;
    return r[0]?.id as string;
  });

  const report: CrudIsolationReport = {
    table,
    appendOnly,
    insertedForA: Boolean(inserted),
    bSeesA: -1,
    bUpdatedA: null,
    bDeletedA: null,
    crossTenantInsertRejected: false,
  };

  await asTenant(appSql, tenantB, async (tx) => {
    const seen = await tx`SELECT id FROM ${ident} WHERE id = ${inserted}`;
    report.bSeesA = seen.length;

    if (!appendOnly) {
      const updated =
        await tx`UPDATE ${ident} SET updated_at = now() WHERE id = ${inserted} RETURNING id`;
      report.bUpdatedA = updated.length;
      const deleted = await tx`DELETE FROM ${ident} WHERE id = ${inserted} RETURNING id`;
      report.bDeletedA = deleted.length;
    }
  });

  // Insert carrying A's tenant_id while scoped to B → WITH CHECK must reject.
  // Its own transaction: the failure aborts that transaction only.
  try {
    await asTenant(appSql, tenantB, async (tx) => {
      const smuggled = { ...row, tenant_id: tenantA };
      await tx`INSERT INTO ${ident} ${tx(smuggled)}`;
    });
    report.crossTenantInsertRejected = false;
  } catch {
    report.crossTenantInsertRejected = true;
  }

  return report;
}
