import { char, date, pgEnum, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { money, quantity, tenantTable } from "./_helpers.js";

/**
 * The `inventory` module schema (T17): the append-only stock ledger
 * (`stock_movements`), the derived on-hand levels (`stock_levels`), the tenant
 * oversell/inventory settings (`inventory_settings`), the serial/IMEI registry
 * (`serials`) with its append-only history (`serial_events`) and the sync serial
 * conflict queue (`serial_conflicts`).
 *
 * Ledgers are append-only (ADR-0007): `stock_movements` and `serial_events` pass
 * `{ appendOnly: true }`, so the app role gets INSERT + SELECT only — a balance
 * is *derived*, never edited. `stock_levels` is a derived cache maintained in the
 * same transaction as the movement that changes it (and recomputed nightly), so
 * it is a normal mutable table.
 *
 * Each table is built with {@link tenantTable}, so it inherits the standard
 * columns and is registered for FORCE RLS + the row_version trigger + per-role
 * grants (applied by migrate()). The CREATE TABLE DDL — the source of truth,
 * including composite same-tenant foreign keys, enums, CHECKs and indexes — lives
 * in migrations/0012_inventory.sql; these definitions mirror it for typed access
 * and to register the tables with the isolation suite.
 *
 * Money is bigint minor units, quantities numeric(14,3) (ADR-0008). The batch
 * dimension of a stock level is **deferred to T18** (batches): T17 levels are per
 * variant × location; `stock_movements.batch_id` is carried (nullable) so the
 * ledger can already reference a batch once T18 adds it.
 */

export const stockMovementReason = pgEnum("stock_movement_reason", [
  "opening",
  "sale",
  "return",
  "adjustment",
  "transfer_out",
  "transfer_in",
  "grn",
  "supplier_return",
  "count_variance",
  "reversal",
]);

export const serialType = pgEnum("serial_type", ["serial", "imei"]);

export const serialStatus = pgEnum("serial_status", [
  "in_stock",
  "sold",
  "returned",
  "in_transit",
  "rma",
  "written_off",
]);

export const oversellPolicy = pgEnum("oversell_policy", ["allow", "warn"]);

export const serialConflictStatus = pgEnum("serial_conflict_status", ["open", "resolved"]);

export const serialConflictResolution = pgEnum("serial_conflict_resolution", [
  "swap_serial",
  "reverse_one",
  "dismissed",
]);

/** The append-only stock ledger: one signed movement per stock event. */
export const stockMovements = tenantTable(
  "stock_movements",
  {
    variantId: uuid("variant_id").notNull(),
    locationId: uuid("location_id").notNull(),
    /** Batch dimension (T18); null in T17. */
    batchId: uuid("batch_id"),
    /** Serial dimension when this movement concerns a serialised unit. */
    serialId: uuid("serial_id"),
    qtyMilli: quantity("qty_milli").notNull(),
    /** Per-unit cost at this movement (minor units): the receipt cost, or the
     * weighted-average snapshot stamped on an outbound movement for margin. */
    unitCostMinor: money("unit_cost_minor"),
    currency: char("currency", { length: 3 }).notNull().default("LKR"),
    reason: stockMovementReason("reason").notNull(),
    /** Source document kind/id (sale, transfer, grn, count…); no FK (cross-module). */
    refType: text("ref_type"),
    refId: uuid("ref_id"),
    /** The movement this one reverses, if any (reversals are new linked rows). */
    reversesId: uuid("reverses_id"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    note: text("note"),
  },
  { appendOnly: true },
);

/** Derived on-hand level + weighted-average cost + reorder policy, per variant × location. */
export const stockLevels = tenantTable("stock_levels", {
  variantId: uuid("variant_id").notNull(),
  locationId: uuid("location_id").notNull(),
  qtyMilli: quantity("qty_milli").notNull().default("0"),
  avgCostMinor: money("avg_cost_minor").notNull().default(0n),
  currency: char("currency", { length: 3 }).notNull().default("LKR"),
  reorderPointMilli: quantity("reorder_point_milli"),
  reorderQtyMilli: quantity("reorder_qty_milli"),
});

/** One row per tenant: the oversell policy (ADR-0007 C1). */
export const inventorySettings = tenantTable("inventory_settings", {
  oversellPolicy: oversellPolicy("oversell_policy").notNull().default("allow"),
});

/** A serialised physical unit (serial/IMEI) with status and warranty window. */
export const serials = tenantTable("serials", {
  variantId: uuid("variant_id").notNull(),
  serialNo: text("serial_no").notNull(),
  serialType: serialType("serial_type").notNull().default("serial"),
  status: serialStatus("status").notNull().default("in_stock"),
  locationId: uuid("location_id"),
  /** Sale this unit left on (sales are T23); nullable uuid, no FK yet. */
  saleRefId: uuid("sale_ref_id"),
  /** Customer who bought it (customers are T31); nullable uuid, no FK yet. */
  customerRefId: uuid("customer_ref_id"),
  warrantyStart: date("warranty_start"),
  warrantyEnd: date("warranty_end"),
});

/** The append-only history of a serial's status transitions. */
export const serialEvents = tenantTable(
  "serial_events",
  {
    serialId: uuid("serial_id").notNull(),
    fromStatus: serialStatus("from_status"),
    toStatus: serialStatus("to_status").notNull(),
    locationId: uuid("location_id"),
    refType: text("ref_type"),
    refId: uuid("ref_id"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
    note: text("note"),
  },
  { appendOnly: true },
);

/** The sync serial-conflict queue (ADR-0007 C5): same serial sold twice offline. */
export const serialConflicts = tenantTable("serial_conflicts", {
  serialId: uuid("serial_id").notNull(),
  status: serialConflictStatus("status").notNull().default("open"),
  resolution: serialConflictResolution("resolution"),
  /** The two conflicting sale references (sales are T23); nullable uuids, no FK. */
  saleRefA: uuid("sale_ref_a"),
  saleRefB: uuid("sale_ref_b"),
  detectedAt: timestamp("detected_at", { withTimezone: true }).notNull().defaultNow(),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  resolvedBy: uuid("resolved_by"),
  note: text("note"),
});
