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

/** Transfer lifecycle (T19): draft → sent → received → closed; a draft may cancel. */
export const transferStatus = pgEnum("transfer_status", [
  "draft",
  "sent",
  "received",
  "closed",
  "cancelled",
]);
/** Stock-take scope (T19): the whole location, or by category/brand. */
export const stockCountScope = pgEnum("stock_count_scope", ["full", "category", "brand"]);
/** Stock-take lifecycle (T19): draft → counting (frozen) → review → approved; may cancel. */
export const stockCountStatus = pgEnum("stock_count_status", [
  "draft",
  "counting",
  "review",
  "approved",
  "cancelled",
]);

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

/**
 * A stock transfer between two locations of the same tenant (T19). The lifecycle
 * (draft → sent → received → closed) and the per-line dispatched/received quantities
 * are the workflow state around the ledger; on-hand still derives from
 * `stock_movements` (transfer_out at the source, transfer_in at the destination). The
 * CREATE TABLE DDL (composite same-tenant FKs to `locations`, distinct-location
 * check) lives in migrations/0014_transfers_stock_takes.sql.
 */
export const transfers = tenantTable("transfers", {
  reference: text("reference"),
  fromLocationId: uuid("from_location_id").notNull(),
  toLocationId: uuid("to_location_id").notNull(),
  status: transferStatus("status").notNull().default("draft"),
  note: text("note"),
  sentAt: timestamp("sent_at", { withTimezone: true }),
  receivedAt: timestamp("received_at", { withTimezone: true }),
  closedAt: timestamp("closed_at", { withTimezone: true }),
  sentBy: uuid("sent_by"),
  receivedBy: uuid("received_by"),
});

/** A line of a transfer: variant (× batch/serial), dispatched and received qty. */
export const transferLines = tenantTable("transfer_lines", {
  transferId: uuid("transfer_id").notNull(),
  variantId: uuid("variant_id").notNull(),
  batchId: uuid("batch_id"),
  serialId: uuid("serial_id"),
  qtyMilli: quantity("qty_milli").notNull(),
  receivedQtyMilli: quantity("received_qty_milli").notNull().default("0"),
  discrepancyReason: text("discrepancy_reason"),
  note: text("note"),
});

/**
 * A stock-take (T19) at one location, full or scoped by category/brand. The freeze
 * snapshots expected levels into `stock_count_lines`; counters tally into
 * `stock_count_entries` (merged into the line's counted quantity); approval posts a
 * `count_variance` movement per non-zero-variance line. DDL in 0014.
 */
export const stockCounts = tenantTable("stock_counts", {
  reference: text("reference"),
  locationId: uuid("location_id").notNull(),
  scope: stockCountScope("scope").notNull().default("full"),
  scopeRef: uuid("scope_ref"),
  status: stockCountStatus("status").notNull().default("draft"),
  note: text("note"),
  frozenAt: timestamp("frozen_at", { withTimezone: true }),
  approvedAt: timestamp("approved_at", { withTimezone: true }),
  approvedBy: uuid("approved_by"),
});

/** A counted line: its frozen snapshot and the merged counted quantity (variance derived). */
export const stockCountLines = tenantTable("stock_count_lines", {
  countId: uuid("count_id").notNull(),
  variantId: uuid("variant_id").notNull(),
  batchId: uuid("batch_id"),
  snapshotQtyMilli: quantity("snapshot_qty_milli").notNull().default("0"),
  countedQtyMilli: quantity("counted_qty_milli").notNull().default("0"),
});

/** One counter's tally for a line, so multiple counters merge without clobbering. */
export const stockCountEntries = tenantTable("stock_count_entries", {
  countId: uuid("count_id").notNull(),
  variantId: uuid("variant_id").notNull(),
  batchId: uuid("batch_id"),
  counterUserId: uuid("counter_user_id").notNull(),
  qtyMilli: quantity("qty_milli").notNull().default("0"),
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
