import {
  boolean,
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
import { tenderKind } from "./sales.js";

/**
 * The returns/refunds schema (T24): post-sale corrections as **new linked
 * transactions** (data-model.md "Sales and payments"; MASTER-PLAN §7). A `reversal`
 * undoes a whole sale; a `return` undoes part of it and may repeat. The original
 * sale is never rewritten — a full reversal flips its `status` to `reversed` and
 * links back via `sales.reversal_of`. Money moves through the refund tenders here
 * and through the append-only stock / credit / loyalty ledgers (never mutated).
 *
 * The CREATE TABLE DDL — the source of truth, with composite same-tenant FKs and
 * indexes — lives in migrations/0016_returns_refunds.sql; these definitions mirror
 * it for typed access and to register the tables for FORCE RLS + the row_version
 * trigger + grants. The enum value sets mirror the Postgres enums created there.
 */

export const saleReturnKind = pgEnum("sale_return_kind", ["reversal", "return"]);
export const returnDisposition = pgEnum("return_disposition", ["restock", "writeoff"]);

/** A reversal or return header, linked to the original sale (null on a blind return). */
export const saleReturns = tenantTable(
  "sale_returns",
  {
    originalSaleId: uuid("original_sale_id"),
    kind: saleReturnKind("kind").notNull(),
    blind: boolean("blind").notNull().default(false),
    terminalId: uuid("terminal_id").notNull(),
    locationId: uuid("location_id").notNull(),
    reason: text("reason").notNull(),
    businessDate: date("business_date").notNull(),
    /** The shift that paid the refund (T25), which may differ from the sale's. */
    shiftId: uuid("shift_id"),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    currency: currency(),
    refundTotalMinor: money("refund_total_minor").notNull().default(0n),
    loyaltyReversed: integer("loyalty_reversed").notNull().default(0),
    creditReversedMinor: money("credit_reversed_minor").notNull().default(0n),
    authorisedBy: text("authorised_by"),
    commandId: uuid("command_id"),
    offlineReference: text("offline_reference"),
    flags: jsonb("flags").notNull().default([]),
  },
  {
    extra: (self) => [
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      unique("sale_returns_tenant_id_id_key").on(self.tenantId!, self.id!),
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("sale_returns_tenant_original_idx").on(self.tenantId!, self.originalSaleId!),
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("sale_returns_tenant_business_date_idx").on(self.tenantId!, self.businessDate!),
    ],
  },
);

/** One returned line, with its stock disposition (restock vs writeoff). */
export const saleReturnLines = tenantTable(
  "sale_return_lines",
  {
    returnId: uuid("return_id").notNull(),
    saleLineNo: integer("sale_line_no"),
    variantId: uuid("variant_id").notNull(),
    productId: uuid("product_id"),
    name: text("name"),
    qtyMilli: quantity("qty_milli").notNull(),
    disposition: returnDisposition("disposition").notNull().default("restock"),
    writeoffReason: text("writeoff_reason"),
    netMinor: money("net_minor").notNull().default(0n),
    taxMinor: money("tax_minor").notNull().default(0n),
    grossMinor: money("gross_minor").notNull().default(0n),
    batch: jsonb("batch").notNull().default([]),
    serials: jsonb("serials").notNull().default([]),
  },
  {
    extra: (self) => [
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("sale_return_lines_tenant_return_idx").on(self.tenantId!, self.returnId!),
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("sale_return_lines_tenant_variant_idx").on(self.tenantId!, self.variantId!),
    ],
  },
);

/** A refund paid out on a return (cash/card/qr/bank/account/loyalty). */
export const saleRefundTenders = tenantTable(
  "sale_refund_tenders",
  {
    returnId: uuid("return_id").notNull(),
    seq: integer("seq").notNull(),
    kind: tenderKind("kind").notNull(),
    amountMinor: money("amount_minor").notNull(),
    currency: currency(),
    cardReference: text("card_reference"),
    pointsRefunded: integer("points_refunded"),
    customerId: uuid("customer_id"),
  },
  {
    extra: (self) => [
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("sale_refund_tenders_tenant_return_idx").on(self.tenantId!, self.returnId!),
    ],
  },
);
