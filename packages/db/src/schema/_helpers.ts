import { sql } from "drizzle-orm";
import {
  type AnyPgColumn,
  bigint,
  char,
  integer,
  numeric,
  type PgColumnBuilderBase,
  type PgTableExtraConfigValue,
  pgTable,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";

/**
 * Column helpers enforcing the platform data conventions (ADR-0008,
 * docs/architecture/data-model.md). Use these instead of hand-rolling column
 * types so money never becomes a float and quantities never lose precision.
 */

/** Money: integer **minor units** (cents). Postgres `bigint`, TS `bigint`. Never a float. */
export const money = (name: string) => bigint(name, { mode: "bigint" });

/** ISO-4217 currency code, default LKR. Pair with {@link money}. */
export const currency = (name = "currency") => char(name, { length: 3 }).notNull().default("LKR");

/** Quantity: `numeric(14,3)` (decimal kg/m/l). TS mirrors it as `qty_milli` integers. */
export const quantity = (name: string) => numeric(name, { precision: 14, scale: 3 });

/** Rate in parts-per-million as an integer. VAT 18% = 180000. */
export const ppmRate = (name: string) => integer(name);

/**
 * Registry of every table built with {@link tenantTable}. Populated as the
 * schema modules load. `migrate()` reads it to apply the FORCE-RLS policy, the
 * `row_version` trigger and the per-role grants to each table, and the
 * generated isolation suite cross-checks it against what is actually in the DB.
 */
export interface TenantTableMeta {
  /** SQL table name. */
  name: string;
  /**
   * Append-only ledger: the `app_<slug>` role gets INSERT + SELECT only;
   * UPDATE and DELETE are revoked (stock/cash/credit/loyalty, audit log).
   */
  appendOnly: boolean;
}

export const tenantTableRegistry: TenantTableMeta[] = [];

/** Reset the registry — test-only, to make registry assertions deterministic. */
export function _resetTenantTableRegistry(): void {
  tenantTableRegistry.length = 0;
}

/** The columns every tenant-owned table inherits. */
function standardColumns() {
  return {
    /** UUIDv7, generated server-side by Postgres 18's native `uuidv7()` (or client-supplied). */
    id: uuid("id").primaryKey().default(sql`uuidv7()`),
    tenantId: uuid("tenant_id").notNull(),
    createdAt: timestamp("created_at", { withTimezone: true }).notNull().defaultNow(),
    updatedAt: timestamp("updated_at", { withTimezone: true }).notNull().defaultNow(),
    /** Per-DB monotonic version, set by the `set_row_version` trigger. */
    rowVersion: bigint("row_version", { mode: "bigint" }).notNull().default(sql`0`),
  };
}

export interface TenantTableOptions {
  appendOnly?: boolean;
  /** Extra table config (indexes, unique constraints). Lead indexes with `tenantId`. */
  extra?: (self: Record<string, AnyPgColumn>) => PgTableExtraConfigValue[];
}

/**
 * Define a tenant-owned table. Adds the standard columns and records the table
 * so that `migrate()` applies FORCE RLS + the tenant-isolation policy, the
 * `row_version` trigger, and the correct per-role grants. A table defined this
 * way cannot silently ship without RLS — and a table defined *without* it is
 * caught by the generated isolation suite.
 */
export function tenantTable<
  TName extends string,
  TColumns extends Record<string, PgColumnBuilderBase>,
>(name: TName, columns: TColumns, options: TenantTableOptions = {}) {
  if (!tenantTableRegistry.some((t) => t.name === name)) {
    tenantTableRegistry.push({ name, appendOnly: options.appendOnly ?? false });
  }
  return pgTable(name, { ...standardColumns(), ...columns }, (self) =>
    options.extra ? options.extra(self as unknown as Record<string, AnyPgColumn>) : [],
  );
}
