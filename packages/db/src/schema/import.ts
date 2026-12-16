import {
  boolean,
  customType,
  integer,
  jsonb,
  pgEnum,
  text,
  timestamp,
  uuid,
} from "drizzle-orm/pg-core";
import { tenantTable } from "./_helpers.js";

/**
 * The import/export tooling schema (T16): `import_jobs` (one row per upload —
 * entity, format, saved mapping, raw bytes, progress counters and an error
 * sample) and `import_mappings` (a named, reusable column mapping per entity).
 * Built with {@link tenantTable}, so each inherits the standard columns and
 * FORCE RLS + row_version + grants.
 *
 * The CREATE TABLE DDL — the source of truth — lives in
 * migrations/0011_import.sql; these mirror it for typed access and to register
 * the tables with the generated isolation suite.
 */

export const importFormat = pgEnum("import_format", ["csv", "xlsx"]);
export const importJobStatus = pgEnum("import_job_status", [
  "pending",
  "validating",
  "validated",
  "committing",
  "committed",
  "failed",
]);

/** Postgres `bytea` ↔ Node `Buffer`. */
const bytea = customType<{ data: Buffer; driverData: Buffer }>({
  dataType() {
    return "bytea";
  },
});

/** One upload's job state: mapping, source bytes, progress and an error sample. */
export const importJobs = tenantTable("import_jobs", {
  entity: text("entity").notNull(),
  format: importFormat("format").notNull().default("csv"),
  filename: text("filename"),
  status: importJobStatus("status").notNull().default("pending"),
  dryRun: boolean("dry_run").notNull().default(true),
  mapping: jsonb("mapping").notNull().default({}),
  sourceBytes: bytea("source_bytes"),
  totalRows: integer("total_rows").notNull().default(0),
  processedRows: integer("processed_rows").notNull().default(0),
  okRows: integer("ok_rows").notNull().default(0),
  errorRows: integer("error_rows").notNull().default(0),
  duplicateRows: integer("duplicate_rows").notNull().default(0),
  errors: jsonb("errors").notNull().default([]),
  message: text("message"),
  createdBy: uuid("created_by"),
  startedAt: timestamp("started_at", { withTimezone: true }),
  finishedAt: timestamp("finished_at", { withTimezone: true }),
});

/** A named, reusable column mapping for one entity. */
export const importMappings = tenantTable("import_mappings", {
  entity: text("entity").notNull(),
  name: text("name").notNull(),
  mapping: jsonb("mapping").notNull().default({}),
});
