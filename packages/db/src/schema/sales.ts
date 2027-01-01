import {
  date,
  index,
  integer,
  jsonb,
  pgEnum,
  text,
  timestamp,
  unique,
  uuid,
} from "drizzle-orm/pg-core";
import { currency, money, quantity, tenantTable } from "./_helpers.js";

/**
 * The `sales` module schema (T23): a completed sale (`sales`) with its priced
 * lines (`sale_lines`) and the tenders that settled it (`sale_tenders`). The POS
 * computes totals with `@comdigit/core` offline; the server re-runs the same
 * engine on ingestion and flags any mismatch — it never silently rewrites what the
 * customer paid (sync-protocol §1.4). A sale is created by the `sale.complete`
 * command (sync-protocol §5); its `id` is the client-generated `sale_id`, and
 * `(tenant_id, terminal_id, receipt_no)` is unique for per-terminal receipt
 * numbering and gap detection (data-model.md "Numbering").
 *
 * Transactions are never updated in place after completion (data-model.md): a void
 * or reversal (T24) is a new linked row via `reversal_of`. The CREATE TABLE DDL —
 * the source of truth, with composite same-tenant FKs and indexes — lives in
 * migrations/0015_sales_payments.sql; these definitions mirror it for typed access
 * and to register the tables for FORCE RLS + the row_version trigger + grants.
 *
 * The enum value sets mirror the Postgres enums created in 0015_sales_payments.sql.
 */

export const saleChannel = pgEnum("sale_channel", ["pos", "phone", "backoffice", "online"]);
export const saleStatus = pgEnum("sale_status", ["completed", "voided", "reversed"]);
/** Tender kinds (R1), mirrored by `@comdigit/core` `TenderKind`. */
export const tenderKind = pgEnum("tender_kind", [
  "cash",
  "card",
  "qr",
  "bank",
  "account",
  "loyalty",
]);

/** A completed sale. Its `id` is the client `sale_id` (sync-protocol §5 dedup key). */
export const sales = tenantTable(
  "sales",
  {
    terminalId: uuid("terminal_id").notNull(),
    locationId: uuid("location_id").notNull(),
    /** Per-terminal receipt number `<LOC>-<TERMINAL>-<seq>` (data-model.md). */
    receiptNo: text("receipt_no").notNull(),
    /** The monotonic receipt sequence on the terminal (gap detection). */
    receiptSeq: integer("receipt_seq").notNull(),
    channel: saleChannel("channel").notNull().default("pos"),
    status: saleStatus("status").notNull().default("completed"),
    /** Business date from the open shift (sync-protocol C12), tenant tz. */
    businessDate: date("business_date").notNull(),
    /** The shift it was rung up in (T25); null from an N-1 terminal with no shift. */
    shiftId: uuid("shift_id"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    currency: currency(),
    /** Pricing mode at sale time: `inclusive` or `exclusive` (tax.ts). */
    pricingMode: text("pricing_mode").notNull().default("exclusive"),
    subtotalMinor: money("subtotal_minor").notNull().default(0n),
    lineDiscountMinor: money("line_discount_minor").notNull().default(0n),
    orderDiscountMinor: money("order_discount_minor").notNull().default(0n),
    netMinor: money("net_minor").notNull().default(0n),
    taxTotalMinor: money("tax_total_minor").notNull().default(0n),
    /** Grand total incl. tax, before cash rounding. */
    totalMinor: money("total_minor").notNull().default(0n),
    cashRoundingMinor: money("cash_rounding_minor").notNull().default(0n),
    /** Amount actually payable (cash-rounded when settled with cash). */
    payableMinor: money("payable_minor").notNull().default(0n),
    changeMinor: money("change_minor").notNull().default(0n),
    loyaltyEarned: integer("loyalty_earned").notNull().default(0),
    loyaltyRedeemed: integer("loyalty_redeemed").notNull().default(0),
    /** Customer refs (no FK: customers are T31), snapshot for warranty/receipts. */
    customerId: uuid("customer_id"),
    customerName: text("customer_name"),
    /** The sale this one reverses/voids (T24), if any. */
    reversalOf: uuid("reversal_of"),
    /** The sync command that created this sale (traceability). */
    commandId: uuid("command_id"),
    /** Non-fatal ingestion annotations (total_mismatch, possible_duplicate, …). */
    flags: jsonb("flags").notNull().default([]),
  },
  {
    extra: (self) => [
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      unique("sales_tenant_id_id_key").on(self.tenantId!, self.id!),
      // Per-terminal receipt uniqueness + the gap-detection scan key.
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      unique("sales_tenant_terminal_receipt_key").on(
        self.tenantId!,
        self.terminalId!,
        self.receiptNo!,
      ),
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("sales_tenant_business_date_idx").on(self.tenantId!, self.businessDate!),
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("sales_tenant_customer_idx").on(self.tenantId!, self.customerId!),
    ],
  },
);

/** One priced line of a sale (the server-recomputed figures, flagged on mismatch). */
export const saleLines = tenantTable(
  "sale_lines",
  {
    saleId: uuid("sale_id").notNull(),
    lineNo: integer("line_no").notNull(),
    variantId: uuid("variant_id").notNull(),
    productId: uuid("product_id"),
    categoryId: uuid("category_id"),
    name: text("name"),
    unitId: uuid("unit_id"),
    qtyMilli: quantity("qty_milli").notNull(),
    unitPriceMinor: money("unit_price_minor").notNull(),
    lineDiscountMinor: money("line_discount_minor").notNull().default(0n),
    orderDiscountShareMinor: money("order_discount_share_minor").notNull().default(0n),
    taxClassId: uuid("tax_class_id"),
    taxPpm: integer("tax_ppm").notNull().default(0),
    netMinor: money("net_minor").notNull().default(0n),
    taxMinor: money("tax_minor").notNull().default(0n),
    grossMinor: money("gross_minor").notNull().default(0n),
    /** The per-selling-unit MRP ceiling applied (PH-2), if any. */
    mrpMinor: money("mrp_minor"),
    /** FEFO batch draws for a batch-tracked line. */
    batch: jsonb("batch").notNull().default([]),
    /** Captured serial/IMEI values for a serial-tracked line. */
    serials: jsonb("serials").notNull().default([]),
  },
  {
    extra: (self) => [
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("sale_lines_tenant_sale_idx").on(self.tenantId!, self.saleId!),
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("sale_lines_tenant_variant_idx").on(self.tenantId!, self.variantId!),
    ],
  },
);

/** A tender that settled a sale (cash/card/qr/bank/account/loyalty). */
export const saleTenders = tenantTable(
  "sale_tenders",
  {
    saleId: uuid("sale_id").notNull(),
    seq: integer("seq").notNull(),
    kind: tenderKind("kind").notNull(),
    amountMinor: money("amount_minor").notNull(),
    currency: currency(),
    /** Points redeemed on a `loyalty` tender (money value is `amount_minor`). */
    pointsRedeemed: integer("points_redeemed"),
    /** The customer an `account`/`loyalty` tender drew on (no FK: customers T31). */
    customerId: uuid("customer_id"),
    meta: jsonb("meta").notNull().default({}),
  },
  {
    extra: (self) => [
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("sale_tenders_tenant_sale_idx").on(self.tenantId!, self.saleId!),
    ],
  },
);
