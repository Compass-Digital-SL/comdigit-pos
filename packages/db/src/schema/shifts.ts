import {
  boolean,
  char,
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
import { currency, money, tenantTable } from "./_helpers.js";

/**
 * The `shifts` module schema (T25): a cashier shift per terminal, the append-only
 * cash ledger its expected cash derives from, the blind denomination count, and the
 * end-of-day card settlement match (ADR-0011 §4). A closed shift and its Z report
 * are immutable — enforced by a trigger, not only by the service.
 *
 * The DDL in migrations/0017_shifts_cash.sql is the source of truth (checks, partial
 * indexes, the trigger); these definitions mirror it for typed access and register
 * the tables for FORCE RLS, row_version and grants.
 */

export const shiftStatus = pgEnum("shift_status", ["open", "closed"]);
export const cashMovementKind = pgEnum("cash_movement_kind", [
  "float",
  "sale",
  "change",
  "paid_in",
  "paid_out",
  "refund",
  "no_sale",
]);
export const cardSettlementSource = pgEnum("card_settlement_source", ["manual", "import"]);
export const cardMatchStatus = pgEnum("card_match_status", [
  "matched",
  "unmatched_pos",
  "unmatched_bank",
  "uncertain",
]);
export const cardMatchResolution = pgEnum("card_match_resolution", [
  "approved",
  "voided",
  "explained",
]);

export const shifts = tenantTable(
  "shifts",
  {
    terminalId: uuid("terminal_id").notNull(),
    locationId: uuid("location_id").notNull(),
    businessDate: date("business_date").notNull(),
    status: shiftStatus("status").notNull().default("open"),
    currency: currency(),
    floatMinor: money("float_minor").notNull(),
    openedAt: timestamp("opened_at", { withTimezone: true }).notNull(),
    openedBy: text("opened_by").notNull(),
    openCommandId: uuid("open_command_id"),
    closedAt: timestamp("closed_at", { withTimezone: true }),
    closedBy: text("closed_by"),
    closeAuthorisedBy: text("close_authorised_by"),
    closeCommandId: uuid("close_command_id"),
    expectedMinor: money("expected_minor"),
    countedMinor: money("counted_minor"),
    varianceMinor: money("variance_minor"),
    varianceFlagged: boolean("variance_flagged").notNull().default(false),
    /** The Z report, frozen at close. */
    zReport: jsonb("z_report"),
    flags: jsonb("flags").notNull().default([]),
  },
  {
    extra: (self) => [
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      unique("shifts_tenant_id_id_key").on(self.tenantId!, self.id!),
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("shifts_tenant_terminal_idx").on(self.tenantId!, self.terminalId!, self.openedAt!),
    ],
  },
);

/** Append-only drawer ledger. Expected cash = the signed sum for the shift. */
export const cashMovements = tenantTable(
  "cash_movements",
  {
    shiftId: uuid("shift_id"),
    terminalId: uuid("terminal_id").notNull(),
    locationId: uuid("location_id").notNull(),
    businessDate: date("business_date").notNull(),
    kind: cashMovementKind("kind").notNull(),
    /** Signed minor units: cash into the drawer is positive. */
    amountMinor: money("amount_minor").notNull(),
    currency: currency(),
    reason: text("reason"),
    actorId: text("actor_id"),
    authorisedBy: text("authorised_by"),
    saleId: uuid("sale_id"),
    returnId: uuid("return_id"),
    commandId: uuid("command_id").notNull(),
    occurredAt: timestamp("occurred_at", { withTimezone: true }).notNull(),
    authorised: boolean("authorised").notNull().default(true),
  },
  {
    appendOnly: true,
    extra: (self) => [
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("cash_movements_tenant_shift_idx").on(self.tenantId!, self.shiftId!),
    ],
  },
);

/** The blind count: one row per denomination. */
export const shiftCounts = tenantTable(
  "shift_counts",
  {
    shiftId: uuid("shift_id").notNull(),
    denominationMinor: money("denomination_minor").notNull(),
    quantity: integer("quantity").notNull(),
  },
  { appendOnly: true },
);

/** The bank machine's settlement report entered or imported at close. */
export const cardSettlements = tenantTable(
  "card_settlements",
  {
    shiftId: uuid("shift_id").notNull(),
    source: cardSettlementSource("source").notNull(),
    reference: text("reference"),
    currency: currency(),
    reportedMinor: money("reported_minor").notNull(),
    bankTotalMinor: money("bank_total_minor").notNull(),
    posTotalMinor: money("pos_total_minor").notNull(),
  },
  { appendOnly: true },
);

/** One matched pair, unmatched transaction or uncertain tender, and its resolution. */
export const cardSettlementItems = tenantTable(
  "card_settlement_items",
  {
    /** Null for an uncertain tender of a shift closed without a bank report. */
    settlementId: uuid("settlement_id"),
    shiftId: uuid("shift_id").notNull(),
    locationId: uuid("location_id").notNull(),
    status: cardMatchStatus("status").notNull(),
    cardTenderId: uuid("card_tender_id"),
    refundTenderId: uuid("refund_tender_id"),
    posAmountMinor: money("pos_amount_minor"),
    bankAmountMinor: money("bank_amount_minor"),
    approvalCode: text("approval_code"),
    last4: char("last4", { length: 4 }),
    resolution: cardMatchResolution("resolution"),
    resolutionNote: text("resolution_note"),
    resolvedByUserId: text("resolved_by_user_id"),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
  },
  {
    extra: (self) => [
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("card_settlement_items_tenant_shift_idx").on(self.tenantId!, self.shiftId!),
    ],
  },
);
