import { z } from "zod";
import { TenderKind } from "./sales.js";

/**
 * Shift, cash and card-reconciliation DTOs (T25): the `shift.*` sync-command
 * payloads (sync-protocol §5) and the back-office read models. Money is integer
 * minor units; only an approval code and last 4 digits of a card are ever carried
 * (ADR-0011).
 */

const uuid = z.string().uuid();
const minor = z.number().int();
const nonNegMinor = minor.nonnegative();
const currency = z.string().length(3);
const isoTime = z.string().datetime({ offset: true });
const businessDate = z.iso.date();
const staffId = z.string().min(1).max(128);
const count = z.number().int().nonnegative();

export const ShiftStatus = z.enum(["open", "closed"]);
export type ShiftStatus = z.infer<typeof ShiftStatus>;

export const CashMovementKind = z.enum([
  "float",
  "sale",
  "change",
  "paid_in",
  "paid_out",
  "refund",
  "no_sale",
]);
export type CashMovementKind = z.infer<typeof CashMovementKind>;

// --- X / Z report ------------------------------------------------------------

const TenderTotal = z.object({ kind: TenderKind, count, amountMinor: minor });

/** The figures of an X or Z report (`@comdigit/core` `ShiftReport`, JSON-safe). */
export const ShiftReport = z.object({
  currency,
  salesCount: count,
  grossMinor: minor,
  netMinor: minor,
  taxMinor: minor,
  discountMinor: minor,
  cashRoundingMinor: minor,
  tenders: z.array(TenderTotal),
  refundTenders: z.array(TenderTotal),
  returnsCount: count,
  returnsMinor: minor,
  reversalsCount: count,
  reversalsMinor: minor,
  voidsCount: count,
  noSaleCount: count,
  cash: z.object({
    floatMinor: minor,
    salesMinor: minor,
    changeMinor: minor,
    refundsMinor: minor,
    paidInMinor: minor,
    paidOutMinor: minor,
    expectedMinor: minor,
  }),
});
export type ShiftReport = z.infer<typeof ShiftReport>;

// --- Command payloads --------------------------------------------------------

export const ShiftOpenPayload = z.object({
  shiftId: uuid,
  terminalId: uuid,
  /** Confirmed by the cashier; every sale in the shift takes this date (C12). */
  businessDate,
  openedAt: isoTime,
  openedBy: staffId,
  floatMinor: nonNegMinor,
  currency,
});
export type ShiftOpenPayload = z.infer<typeof ShiftOpenPayload>;

/** Paid in, paid out or a no-sale drawer opening. */
export const ShiftCashMovementPayload = z
  .object({
    shiftId: uuid,
    terminalId: uuid,
    kind: z.enum(["paid_in", "paid_out", "no_sale"]),
    /** The magnitude; the kind decides the direction. */
    amountMinor: nonNegMinor,
    reason: z.string().trim().max(200).optional(),
    actorId: staffId,
    authorisedBy: staffId.optional(),
    occurredAt: isoTime,
  })
  .refine((p) => (p.kind === "no_sale" ? p.amountMinor === 0 : p.amountMinor > 0), {
    message: "a no-sale moves no cash; a paid in/out needs an amount",
    path: ["amountMinor"],
  })
  .refine((p) => p.kind === "no_sale" || Boolean(p.reason), {
    message: "a paid in/out needs a reason",
    path: ["reason"],
  });
export type ShiftCashMovementPayload = z.infer<typeof ShiftCashMovementPayload>;

export const DenominationCount = z.object({
  denominationMinor: minor.positive(),
  quantity: count.max(100_000),
});
export type DenominationCount = z.infer<typeof DenominationCount>;

export const BankSettlementLineInput = z.object({
  approvalCode: z.string().trim().min(1).max(64),
  last4: z
    .string()
    .regex(/^\d{4}$/)
    .nullish(),
  /** Negative for a refund. */
  amountMinor: minor,
});
export type BankSettlementLineInput = z.infer<typeof BankSettlementLineInput>;

export const CardSettlementSource = z.enum(["manual", "import"]);
export type CardSettlementSource = z.infer<typeof CardSettlementSource>;

export const CardSettlementInput = z.object({
  source: CardSettlementSource,
  reference: z.string().trim().max(64).optional(),
  /** The total printed on the bank machine's report. */
  reportedMinor: minor,
  lines: z.array(BankSettlementLineInput).max(2000),
});
export type CardSettlementInput = z.infer<typeof CardSettlementInput>;

export const ShiftClosePayload = z.object({
  shiftId: uuid,
  terminalId: uuid,
  closedAt: isoTime,
  closedBy: staffId,
  authorisedBy: staffId.optional(),
  counts: z.array(DenominationCount).max(50),
  countedMinor: nonNegMinor,
  /** The Z the terminal computed; compared with the server's, never trusted. */
  declared: ShiftReport,
  /** Absent when the cashier had no bank report to enter. */
  settlement: CardSettlementInput.optional(),
});
export type ShiftClosePayload = z.infer<typeof ShiftClosePayload>;

// --- Read models (back office) ----------------------------------------------

export const ShiftSummary = z.object({
  id: uuid,
  terminalId: uuid,
  locationId: uuid,
  businessDate,
  status: ShiftStatus,
  currency,
  openedAt: isoTime,
  openedBy: z.string(),
  closedAt: isoTime.nullable(),
  closedBy: z.string().nullable(),
  floatMinor: minor,
  /** Null while open: the drawer has not been counted. */
  expectedMinor: minor.nullable(),
  countedMinor: minor.nullable(),
  varianceMinor: minor.nullable(),
  varianceFlagged: z.boolean(),
  /** Card settlement items still waiting for a decision. */
  openCardItems: count,
  flags: z.array(z.string()),
});
export type ShiftSummary = z.infer<typeof ShiftSummary>;

export const ListShiftsQuery = z.object({
  terminalId: uuid.optional(),
  locationId: uuid.optional(),
  businessDate: businessDate.optional(),
  status: ShiftStatus.optional(),
  /**
   * `variance`: cash variance over the limit. `cards`: unresolved card items.
   * `no_report`: took cards but closed without a bank report.
   */
  review: z.enum(["variance", "cards", "no_report"]).optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().nonnegative().optional(),
});
export type ListShiftsQuery = z.infer<typeof ListShiftsQuery>;
export const ListShiftsResponse = z.object({ shifts: z.array(ShiftSummary), total: count });
export type ListShiftsResponse = z.infer<typeof ListShiftsResponse>;

export const CardMatchStatus = z.enum(["matched", "unmatched_pos", "unmatched_bank", "uncertain"]);
export type CardMatchStatus = z.infer<typeof CardMatchStatus>;

export const CardMatchResolution = z.enum(["approved", "voided", "explained"]);
export type CardMatchResolution = z.infer<typeof CardMatchResolution>;

export const CardSettlementItem = z.object({
  id: uuid,
  shiftId: uuid,
  status: CardMatchStatus,
  approvalCode: z.string().nullable(),
  last4: z.string().nullable(),
  posAmountMinor: minor.nullable(),
  bankAmountMinor: minor.nullable(),
  resolution: CardMatchResolution.nullable(),
  resolutionNote: z.string().nullable(),
  resolvedAt: isoTime.nullable(),
});
export type CardSettlementItem = z.infer<typeof CardSettlementItem>;

export const CardSettlement = z.object({
  id: uuid,
  source: CardSettlementSource,
  reference: z.string().nullable(),
  reportedMinor: minor,
  bankTotalMinor: minor,
  posTotalMinor: minor,
});
export type CardSettlement = z.infer<typeof CardSettlement>;

export const ShiftDetail = ShiftSummary.extend({
  /** The frozen Z once closed; a live X while open. */
  report: ShiftReport,
  /** Cash posted after the close (a late sync). It never alters the Z. */
  lateCashMinor: minor,
  counts: z.array(DenominationCount),
  /** Null when the cashier had no bank report. */
  settlement: CardSettlement.nullable(),
  /** The match result; without a bank report, only the uncertain tenders. */
  cardItems: z.array(CardSettlementItem),
});
export type ShiftDetail = z.infer<typeof ShiftDetail>;

export const ShiftParams = z.object({ id: uuid });
export type ShiftParams = z.infer<typeof ShiftParams>;
export const ShiftResponse = z.object({ shift: ShiftDetail });
export type ShiftResponse = z.infer<typeof ShiftResponse>;

export const CashMovementRow = z.object({
  id: uuid,
  shiftId: uuid.nullable(),
  terminalId: uuid,
  locationId: uuid,
  businessDate,
  kind: CashMovementKind,
  amountMinor: minor,
  currency,
  reason: z.string().nullable(),
  actorId: z.string().nullable(),
  authorisedBy: z.string().nullable(),
  /** False when nobody involved held the permission: a loss-prevention signal. */
  authorised: z.boolean(),
  saleId: uuid.nullable(),
  returnId: uuid.nullable(),
  occurredAt: isoTime,
});
export type CashMovementRow = z.infer<typeof CashMovementRow>;

export const ListCashMovementsQuery = z.object({
  shiftId: uuid.optional(),
  locationId: uuid.optional(),
  kind: CashMovementKind.optional(),
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().nonnegative().optional(),
});
export type ListCashMovementsQuery = z.infer<typeof ListCashMovementsQuery>;
export const ListCashMovementsResponse = z.object({
  movements: z.array(CashMovementRow),
  total: count,
});
export type ListCashMovementsResponse = z.infer<typeof ListCashMovementsResponse>;

/** Settle one unmatched or uncertain card item. The note is kept in the audit log. */
export const ResolveCardItemBody = z.object({
  resolution: CardMatchResolution,
  note: z.string().trim().min(3).max(500),
});
export type ResolveCardItemBody = z.infer<typeof ResolveCardItemBody>;
export const CardItemResponse = z.object({ item: CardSettlementItem });
export type CardItemResponse = z.infer<typeof CardItemResponse>;
