import { char, index, integer, pgEnum, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { currency, money, tenantTable } from "./_helpers.js";

/**
 * The `payments` module schema (T23). In R1 shops use standalone bank card
 * machines (ADR-0011): the POS never sees card data, only the approval code and
 * last 4 digits, so nothing here is in PCI DSS scope. `card_tenders` records those
 * safeguards and the tender's state (`approved | uncertain | voided`); an
 * `uncertain` tender is surfaced for end-of-day review, a `voided` one carries the
 * void reference entered on the machine.
 *
 * The append-only `customer_credit_ledger` and `loyalty_ledger` are created here by
 * the sale path (sync-protocol C8 credit, C9 loyalty): balances derive from them
 * (data-model.md "Ledgers and balances"). The customers and loyalty **master**
 * tables and read models land with T31/T32, which expand these ledgers; T23 owns
 * only the sale-side writes, keyed by `customer_id` with no FK (customers are T31).
 *
 * The enum value sets mirror the Postgres enums created in 0015_sales_payments.sql.
 */

export const cardTenderState = pgEnum("card_tender_state", ["approved", "uncertain", "voided"]);
export const creditLedgerReason = pgEnum("credit_ledger_reason", [
  "sale",
  "payment",
  "adjustment",
  "reversal",
]);
export const loyaltyLedgerReason = pgEnum("loyalty_ledger_reason", [
  "earn",
  "redeem",
  "expire",
  "adjust",
  "reversal",
]);

/** The ADR-0011 card-tender safeguards for a card tender on a sale. */
export const cardTenders = tenantTable(
  "card_tenders",
  {
    saleId: uuid("sale_id").notNull(),
    /** Matches the `sale_tenders.seq` of the card tender it details. */
    tenderSeq: integer("tender_seq").notNull(),
    approvalCode: text("approval_code"),
    last4: char("last4", { length: 4 }),
    state: cardTenderState("state").notNull(),
    /** The reference entered when the card was voided on the bank machine. */
    voidReference: text("void_reference"),
    /** The manager (staff id) who authorised a card tender with missing evidence. */
    authorisedBy: text("authorised_by"),
    amountMinor: money("amount_minor").notNull(),
    currency: currency(),
    resolvedAt: timestamp("resolved_at", { withTimezone: true }),
    resolvedByUserId: text("resolved_by_user_id"),
  },
  {
    extra: (self) => [
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("card_tenders_tenant_sale_idx").on(self.tenantId!, self.saleId!),
      // Uncertain-tender review queue (EOD reconciliation, T25).
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("card_tenders_tenant_state_idx").on(self.tenantId!, self.state!),
    ],
  },
);

/** Append-only customer credit ledger (C8). Balance derives from the signed sum. */
export const customerCreditLedger = tenantTable(
  "customer_credit_ledger",
  {
    customerId: uuid("customer_id").notNull(),
    saleId: uuid("sale_id"),
    /** Signed minor units: a credit sale is positive (owed), a payment negative. */
    amountMinor: money("amount_minor").notNull(),
    currency: currency(),
    reason: creditLedgerReason("reason").notNull(),
    note: text("note"),
  },
  {
    appendOnly: true,
    extra: (self) => [
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("customer_credit_ledger_tenant_customer_idx").on(self.tenantId!, self.customerId!),
    ],
  },
);

/** Append-only loyalty ledger (C9). Balance derives from the signed sum of points. */
export const loyaltyLedger = tenantTable(
  "loyalty_ledger",
  {
    customerId: uuid("customer_id").notNull(),
    saleId: uuid("sale_id"),
    /** Signed points: earn positive, redeem negative. */
    points: integer("points").notNull(),
    reason: loyaltyLedgerReason("reason").notNull(),
    note: text("note"),
  },
  {
    appendOnly: true,
    extra: (self) => [
      // biome-ignore lint/style/noNonNullAssertion: standard + declared columns always exist.
      index("loyalty_ledger_tenant_customer_idx").on(self.tenantId!, self.customerId!),
    ],
  },
);
