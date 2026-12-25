import { char, date, integer, jsonb, pgEnum, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { money, quantity, tenantTable } from "./_helpers.js";

/**
 * The `inventory` module schema (T17): the append-only stock ledger
 * (`stock_movements`), the derived levels (`stock_levels`) and weighted-average
 * cost (`variant_costs`) it maintains in the same transaction, reorder points,
 * the serial/IMEI lifecycle (`serials`) and the offline serial-conflict queue
 * (`serial_conflicts`, sync-protocol C5). Batches (T18), transfers/counts (T19)
 * and GRN (T33) are out of scope; a movement carries a nullable `batch_id` so
 * those tasks can extend it without a breaking migration.
 *
 * Each table is built with {@link tenantTable}, so it inherits the standard
 * columns and is registered for FORCE RLS + the row_version trigger + per-role
 * grants (applied by migrate()). `stock_movements` is append-only: the app role
 * gets INSERT + SELECT only (acceptance: no UPDATE/DELETE of movements). The
 * CREATE TABLE DDL — the source of truth, incl. composite same-tenant FKs and
 * indexes — lives in migrations/0012_inventory.sql; these definitions mirror it.
 *
 * The enum value sets mirror the Postgres enums created in 0012_inventory.sql.
 */

export const movementReason = pgEnum("movement_reason", [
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
export const serialConflictStatus = pgEnum("serial_conflict_status", ["open", "resolved"]);

/** The append-only stock ledger; balances derive from it (data-model.md). */
export const stockMovements = tenantTable(
  "stock_movements",
  {
    variantId: uuid("variant_id").notNull(),
    locationId: uuid("location_id").notNull(),
    /** Batch is added in T18; carried nullable now so movements extend cleanly. */
    batchId: uuid("batch_id"),
    serialId: uuid("serial_id"),
    /** Signed quantity in milli units (a sale is negative). */
    qtyMilli: quantity("qty_milli").notNull(),
    /** Unit cost: the receipt cost on a receipt, the average snapshot on a sale. */
    unitCostMinor: money("unit_cost_minor"),
    currency: char("currency", { length: 3 }).notNull().default("LKR"),
    reason: movementReason("reason").notNull(),
    refType: text("ref_type"),
    refId: uuid("ref_id"),
    note: text("note"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull().defaultNow(),
  },
  { appendOnly: true },
);

/** Derived on-hand level per variant × location, maintained in the movement tx. */
export const stockLevels = tenantTable("stock_levels", {
  variantId: uuid("variant_id").notNull(),
  locationId: uuid("location_id").notNull(),
  qtyMilli: quantity("qty_milli").notNull().default("0"),
});

/** Weighted-average cost per variant × location (updated on receipts). */
export const variantCosts = tenantTable("variant_costs", {
  variantId: uuid("variant_id").notNull(),
  locationId: uuid("location_id").notNull(),
  avgCostMinor: money("avg_cost_minor").notNull().default(0n),
  currency: char("currency", { length: 3 }).notNull().default("LKR"),
  onHandQtyMilli: quantity("on_hand_qty_milli").notNull().default("0"),
});

/** Reorder point and reorder quantity per variant × location (low-stock query). */
export const reorderPoints = tenantTable("reorder_points", {
  variantId: uuid("variant_id").notNull(),
  locationId: uuid("location_id").notNull(),
  reorderPointMilli: quantity("reorder_point_milli").notNull().default("0"),
  reorderQtyMilli: quantity("reorder_qty_milli").notNull().default("0"),
});

/** A serial/IMEI-tracked unit, with its lifecycle status and warranty window. */
export const serials = tenantTable("serials", {
  variantId: uuid("variant_id").notNull(),
  serial: text("serial").notNull(),
  serialTypeKind: serialType("serial_type").notNull().default("serial"),
  status: serialStatus("status").notNull().default("in_stock"),
  locationId: uuid("location_id"),
  /** Sale/customer refs captured at sale time (sales T23, customers T31; no FK). */
  saleId: uuid("sale_id"),
  customerId: uuid("customer_id"),
  customerName: text("customer_name"),
  soldAt: timestamp("sold_at", { withTimezone: true }),
  warrantyStart: date("warranty_start"),
  warrantyEnd: date("warranty_end"),
  note: text("note"),
});

/**
 * A stock batch (lot) of a variant (T18): its lot number, expiry and manufacture
 * dates, an optional per-batch MRP override (PH-2 — packs may differ in price) and
 * supplier reference. Batch on-hand is derived from `stock_movements` that carry
 * this `batch_id`; this row is the batch's identity and expiry metadata. The CREATE
 * TABLE DDL (composite same-tenant FK, unique lot per variant) lives in
 * migrations/0013_batches.sql.
 */
export const batches = tenantTable("batches", {
  variantId: uuid("variant_id").notNull(),
  lotNo: text("lot_no").notNull(),
  expiryDate: date("expiry_date"),
  manufactureDate: date("manufacture_date"),
  /** Per-batch MRP ceiling override in minor units (null = use the product MRP). */
  mrpOverrideMinor: money("mrp_override_minor"),
  supplierRef: text("supplier_ref"),
  note: text("note"),
});

/**
 * Idempotency ledger for near-expiry alerts (T18): one row per batch per threshold
 * once that alert has been raised. The nightly job inserts ON CONFLICT DO NOTHING
 * and only notifies for newly inserted rows, so an alert fires exactly once per
 * batch per threshold (acceptance).
 */
export const batchExpiryAlerts = tenantTable("batch_expiry_alerts", {
  batchId: uuid("batch_id").notNull(),
  thresholdDays: integer("threshold_days").notNull(),
  expiryDate: date("expiry_date").notNull(),
});

/** The offline serial double-sale conflict queue (sync-protocol C5). */
export const serialConflicts = tenantTable("serial_conflicts", {
  serial: text("serial").notNull(),
  serialId: uuid("serial_id"),
  reason: text("reason").notNull(),
  status: serialConflictStatus("status").notNull().default("open"),
  details: jsonb("details").notNull().default({}),
  resolution: text("resolution"),
  resolvedBy: uuid("resolved_by"),
  resolvedAt: timestamp("resolved_at", { withTimezone: true }),
});
