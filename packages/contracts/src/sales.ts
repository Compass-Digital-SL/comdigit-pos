import { z } from "zod";
import { CashRoundingStep, PricingMode } from "./pricing.js";

/**
 * Sales & payments DTOs (T23), shared by the API, the SDK and the POS client:
 * the `sale.complete` sync-command payload (sync-protocol §5), the back-office
 * sales read models, receipt-gap detection, and the card-tender review/resolve
 * surface (ADR-0011).
 *
 * Money is integer **minor units** and quantities integer **milli units** — never
 * a float (the bigint domain maths lives in `@comdigit/core`; these are the
 * JSON-safe wire integers). Times are ISO strings; `businessDate` is a yyyy-mm-dd
 * calendar day. Command payloads are validated by the server-side handler against
 * {@link SaleCompletePayload} before anything is written (sync-protocol C13).
 */

const uuid = z.string().uuid();
const minorAmount = z.number().int();
const nonNegMinor = z.number().int().nonnegative();
const qtyMilli = z.number().int().positive();
const currency = z.string().length(3);
const isoTime = z.string().datetime({ offset: true });
const businessDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected yyyy-mm-dd");

// --- Enums ------------------------------------------------------------------

export const TenderKind = z.enum(["cash", "card", "qr", "bank", "account", "loyalty"]);
export type TenderKind = z.infer<typeof TenderKind>;

export const CardTenderState = z.enum(["approved", "uncertain", "voided"]);
export type CardTenderState = z.infer<typeof CardTenderState>;

export const SaleChannel = z.enum(["pos", "phone", "backoffice", "online"]);
export type SaleChannel = z.infer<typeof SaleChannel>;

export const SaleStatus = z.enum(["completed", "voided", "reversed"]);
export type SaleStatus = z.infer<typeof SaleStatus>;

// PricingMode and CashRoundingStep are shared with the pricing DTOs (imported above).

// --- sale.complete command payload (sync-protocol §5) -----------------------

/** A discount on the wire: a percentage (ppm) or a fixed amount (minor units). */
export const WireDiscount = z.discriminatedUnion("kind", [
  z.object({ kind: z.literal("percent"), ppm: z.number().int().nonnegative() }),
  z.object({ kind: z.literal("amount"), amountMinor: nonNegMinor }),
]);
export type WireDiscount = z.infer<typeof WireDiscount>;

export const BatchDrawInput = z.object({
  batchId: uuid,
  qtyMilli,
  expiry: z.string().nullish(),
  mrpOverrideMinor: minorAmount.nullish(),
});
export type BatchDrawInput = z.infer<typeof BatchDrawInput>;

export const SerialCaptureInput = z.object({
  value: z.string().min(1).max(128),
  type: z.enum(["serial", "imei"]),
});
export type SerialCaptureInput = z.infer<typeof SerialCaptureInput>;

export const SaleLineInput = z.object({
  lineId: uuid.optional(),
  variantId: uuid,
  productId: uuid.nullish(),
  categoryId: uuid.nullish(),
  name: z.string().max(400).optional(),
  unitId: uuid.nullish(),
  qtyMilli,
  /** The quantity in **base** selling units (milli), for the stock ledger. */
  baseQtyMilli: z.number().int().positive().optional(),
  /** The price snapshot the terminal sold at (sync-protocol C10). */
  unitPriceMinor: nonNegMinor,
  taxClassId: uuid.nullish(),
  lineDiscount: WireDiscount.optional(),
  /** Per-base-unit MRP ceiling (PH-2); null = no cap. */
  mrpMinor: minorAmount.nullish(),
  loyaltyEligible: z.boolean().optional(),
  batch: z.array(BatchDrawInput).optional(),
  serials: z.array(SerialCaptureInput).optional(),
});
export type SaleLineInput = z.infer<typeof SaleLineInput>;

/** The ADR-0011 card safeguards carried on a card tender. */
export const CardDetailInput = z.object({
  approvalCode: z.string().max(64).optional(),
  last4: z
    .string()
    .regex(/^\d{4}$/)
    .optional(),
  state: CardTenderState,
  voidReference: z.string().max(128).optional(),
  authorisedBy: z.string().max(128).optional(),
});
export type CardDetailInput = z.infer<typeof CardDetailInput>;

export const SaleTenderInput = z.object({
  kind: TenderKind,
  amountMinor: nonNegMinor,
  card: CardDetailInput.optional(),
  pointsRedeemed: z.number().int().nonnegative().optional(),
  customerId: uuid.optional(),
});
export type SaleTenderInput = z.infer<typeof SaleTenderInput>;

/** A tax-rate snapshot so the server recomputes with the terminal's rates (C10). */
export const TaxRateSnapshot = z.object({
  taxClassId: uuid,
  ppm: z.number().int().nonnegative(),
  effectiveFrom: z.number().int(),
  effectiveTo: z.number().int().nullable(),
});
export type TaxRateSnapshot = z.infer<typeof TaxRateSnapshot>;

/** The totals the terminal computed; the server recompute is compared to these. */
export const SaleTotals = z.object({
  subtotalMinor: minorAmount,
  lineDiscountMinor: minorAmount,
  orderDiscountMinor: minorAmount,
  netMinor: minorAmount,
  taxTotalMinor: minorAmount,
  totalMinor: minorAmount,
  cashRoundingMinor: minorAmount,
  payableMinor: minorAmount,
  changeMinor: minorAmount,
  loyaltyEarned: z.number().int(),
  loyaltyRedeemed: z.number().int(),
});
export type SaleTotals = z.infer<typeof SaleTotals>;

/** The `sale.complete` command payload (sync-protocol §5). */
export const SaleCompletePayload = z.object({
  saleId: uuid,
  receiptNo: z.string().min(1).max(64),
  receiptSeq: z.number().int().nonnegative(),
  terminalId: uuid,
  locationId: uuid,
  channel: SaleChannel.default("pos"),
  businessDate,
  /** The open shift (T25). Optional: an N-1 terminal does not send it. */
  shiftId: uuid.optional(),
  occurredAt: isoTime,
  currency,
  pricingMode: PricingMode,
  cashRoundingStep: CashRoundingStep.optional(),
  taxRates: z.array(TaxRateSnapshot).default([]),
  lines: z.array(SaleLineInput).min(1),
  orderDiscount: WireDiscount.optional(),
  tenders: z.array(SaleTenderInput).min(1),
  customerId: uuid.optional(),
  customerName: z.string().max(400).optional(),
  totals: SaleTotals,
  /** C8 context: available credit at last sync, for the over-limit flag. */
  availableCreditMinor: minorAmount.optional(),
});
export type SaleCompletePayload = z.infer<typeof SaleCompletePayload>;

/** The `card.tender_uncertain_resolve` command payload (ADR-0011 §3). */
export const CardResolvePayload = z.object({
  saleId: uuid,
  tenderSeq: z.number().int().nonnegative(),
  /** approved (slip found), or voided-on-terminal with a reference. */
  resolution: z.enum(["approved", "voided"]),
  approvalCode: z.string().max(64).optional(),
  last4: z
    .string()
    .regex(/^\d{4}$/)
    .optional(),
  voidReference: z.string().max(128).optional(),
});
export type CardResolvePayload = z.infer<typeof CardResolvePayload>;

// --- Void / reverse / return / refund (T24, sync-protocol C11) ---------------

/** Whether a returned line goes back to sellable stock or is written off. */
export const ReturnDisposition = z.enum(["restock", "writeoff"]);
export type ReturnDisposition = z.infer<typeof ReturnDisposition>;

/** A post-sale correction: a full reversal or a (possibly partial) return. */
export const SaleReturnKind = z.enum(["reversal", "return"]);
export type SaleReturnKind = z.infer<typeof SaleReturnKind>;

/** How a returned serial is dispositioned (back to stock, RMA, or written off). */
export const ReturnSerialDisposition = z.enum(["returned", "rma", "written_off"]);
export type ReturnSerialDisposition = z.infer<typeof ReturnSerialDisposition>;

/** A serial handed back on a return, with where it goes. */
export const ReturnSerialInput = z.object({
  value: z.string().min(1).max(128),
  disposition: ReturnSerialDisposition,
});
export type ReturnSerialInput = z.infer<typeof ReturnSerialInput>;

/** A refund paid out on a return/reversal. A card refund must carry its reference. */
export const RefundTenderInput = z.object({
  kind: TenderKind,
  amountMinor: nonNegMinor,
  /** The bank-machine refund reference (required for a `card` refund, C11). */
  cardReference: z.string().max(128).optional(),
  /** Points handed back on a `loyalty` refund (money value is `amountMinor`). */
  pointsRefunded: z.number().int().nonnegative().optional(),
  /** The customer a store-credit (`account`) / `loyalty` refund is paid to. */
  customerId: uuid.optional(),
});
export type RefundTenderInput = z.infer<typeof RefundTenderInput>;

/** One line being returned. `saleLineNo` is absent on a blind (no-receipt) return. */
export const ReturnLineInput = z.object({
  saleLineNo: z.number().int().positive().optional(),
  variantId: uuid,
  productId: uuid.nullish(),
  name: z.string().max(400).optional(),
  qtyMilli,
  /** Quantity in base stock units (milli); falls back to {@link qtyMilli}. */
  baseQtyMilli: z.number().int().positive().optional(),
  disposition: ReturnDisposition.default("restock"),
  writeoffReason: z.string().max(200).optional(),
  /** Batch draws to restock (exact batches the line was sold from). */
  batch: z.array(BatchDrawInput).optional(),
  serials: z.array(ReturnSerialInput).optional(),
});
export type ReturnLineInput = z.infer<typeof ReturnLineInput>;

/**
 * The `sale.reverse` command payload (sync-protocol §5, C11). A full reversal of a
 * completed sale: `saleId` is the **new** reversal transaction's own id (the sync
 * dedup key — unique, never the original's), `originalSaleId` is the sale being
 * reversed. `offlineReference` carries the manually-entered reference when reversing
 * another terminal's sale offline (C11); `authorisedBy` is the manager staff id when
 * the operator lacked `sales.reverse` (audited override).
 */
export const SaleReversePayload = z.object({
  saleId: uuid,
  originalSaleId: uuid,
  terminalId: uuid,
  locationId: uuid,
  reason: z.string().min(1).max(200),
  businessDate,
  /** The open shift (T25). Optional: an N-1 terminal does not send it. */
  shiftId: uuid.optional(),
  occurredAt: isoTime,
  currency,
  refunds: z.array(RefundTenderInput).default([]),
  authorisedBy: z.string().max(128).optional(),
  /** Manual reference for reversing a sale this terminal did not ring up (C11). */
  offlineReference: z.string().max(128).optional(),
});
export type SaleReversePayload = z.infer<typeof SaleReversePayload>;

/**
 * The `return.complete` command payload (sync-protocol §5). A (possibly partial)
 * return: `saleId` is the **new** return transaction's own id (the dedup key),
 * `originalSaleId` the sale the goods came from (absent on a blind return, which
 * needs `sales.refund` + a reason). Quantities are validated server-side against the
 * sale and all prior returns so a line can never be over-returned.
 */
export const ReturnCompletePayload = z.object({
  saleId: uuid,
  originalSaleId: uuid.optional(),
  blind: z.boolean().default(false),
  terminalId: uuid,
  locationId: uuid,
  reason: z.string().min(1).max(200),
  businessDate,
  /** The open shift (T25). Optional: an N-1 terminal does not send it. */
  shiftId: uuid.optional(),
  occurredAt: isoTime,
  currency,
  lines: z.array(ReturnLineInput).min(1),
  refunds: z.array(RefundTenderInput).default([]),
  customerId: uuid.optional(),
  /** Loyalty points to reverse (earned on the original sale) — signed by the server. */
  loyaltyReversed: z.number().int().nonnegative().default(0),
  authorisedBy: z.string().max(128).optional(),
});
export type ReturnCompletePayload = z.infer<typeof ReturnCompletePayload>;

// --- Return read models (back office; UI in T30) ----------------------------

export const ReturnLineRow = z.object({
  lineNo: z.number().int(),
  variantId: uuid,
  name: z.string().nullish(),
  qtyMilli: z.number().int(),
  disposition: ReturnDisposition,
  writeoffReason: z.string().nullish(),
  netMinor: minorAmount,
  taxMinor: minorAmount,
  grossMinor: minorAmount,
});
export type ReturnLineRow = z.infer<typeof ReturnLineRow>;

export const RefundTenderRow = z.object({
  seq: z.number().int(),
  kind: TenderKind,
  amountMinor: minorAmount,
  currency,
  cardReference: z.string().nullish(),
  pointsRefunded: z.number().int().nullish(),
});
export type RefundTenderRow = z.infer<typeof RefundTenderRow>;

export const SaleReturnSummary = z.object({
  id: uuid,
  originalSaleId: uuid.nullish(),
  kind: SaleReturnKind,
  blind: z.boolean(),
  terminalId: uuid,
  locationId: uuid,
  reason: z.string(),
  businessDate,
  occurredAt: isoTime,
  currency,
  refundTotalMinor: minorAmount,
  loyaltyReversed: z.number().int(),
  creditReversedMinor: minorAmount,
  flags: z.array(z.string()),
});
export type SaleReturnSummary = z.infer<typeof SaleReturnSummary>;

export const SaleReturnDetail = SaleReturnSummary.extend({
  lines: z.array(ReturnLineRow),
  refunds: z.array(RefundTenderRow),
});
export type SaleReturnDetail = z.infer<typeof SaleReturnDetail>;

export const ListReturnsQuery = z.object({
  originalSaleId: uuid.optional(),
  terminalId: uuid.optional(),
  locationId: uuid.optional(),
  businessDate: businessDate.optional(),
  kind: SaleReturnKind.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().nonnegative().optional(),
});
export type ListReturnsQuery = z.infer<typeof ListReturnsQuery>;

export const ListReturnsResponse = z.object({
  returns: z.array(SaleReturnSummary),
  total: z.number().int().nonnegative(),
});
export type ListReturnsResponse = z.infer<typeof ListReturnsResponse>;

export const SaleReturnResponse = z.object({ saleReturn: SaleReturnDetail });
export type SaleReturnResponse = z.infer<typeof SaleReturnResponse>;

export const ReturnParams = z.object({ id: uuid });
export type ReturnParams = z.infer<typeof ReturnParams>;

// --- Read models (back office; UI in T30) -----------------------------------

export const SaleTenderRow = z.object({
  seq: z.number().int(),
  kind: TenderKind,
  amountMinor: minorAmount,
  currency,
  pointsRedeemed: z.number().int().nullish(),
  card: z
    .object({
      approvalCode: z.string().nullish(),
      last4: z.string().nullish(),
      state: CardTenderState,
      voidReference: z.string().nullish(),
      authorisedBy: z.string().nullish(),
    })
    .nullish(),
});
export type SaleTenderRow = z.infer<typeof SaleTenderRow>;

export const SaleLineRow = z.object({
  lineNo: z.number().int(),
  variantId: uuid,
  name: z.string().nullish(),
  qtyMilli: z.number().int(),
  unitPriceMinor: minorAmount,
  lineDiscountMinor: minorAmount,
  orderDiscountShareMinor: minorAmount,
  taxPpm: z.number().int(),
  netMinor: minorAmount,
  taxMinor: minorAmount,
  grossMinor: minorAmount,
  mrpMinor: minorAmount.nullish(),
});
export type SaleLineRow = z.infer<typeof SaleLineRow>;

export const SaleSummary = z.object({
  id: uuid,
  receiptNo: z.string(),
  terminalId: uuid,
  locationId: uuid,
  channel: SaleChannel,
  status: SaleStatus,
  businessDate,
  occurredAt: isoTime,
  currency,
  totalMinor: minorAmount,
  payableMinor: minorAmount,
  customerId: uuid.nullish(),
  customerName: z.string().nullish(),
  flags: z.array(z.string()),
});
export type SaleSummary = z.infer<typeof SaleSummary>;

export const SaleDetail = SaleSummary.extend({
  subtotalMinor: minorAmount,
  lineDiscountMinor: minorAmount,
  orderDiscountMinor: minorAmount,
  netMinor: minorAmount,
  taxTotalMinor: minorAmount,
  cashRoundingMinor: minorAmount,
  changeMinor: minorAmount,
  loyaltyEarned: z.number().int(),
  loyaltyRedeemed: z.number().int(),
  lines: z.array(SaleLineRow),
  tenders: z.array(SaleTenderRow),
});
export type SaleDetail = z.infer<typeof SaleDetail>;

export const ListSalesQuery = z.object({
  terminalId: uuid.optional(),
  locationId: uuid.optional(),
  businessDate: businessDate.optional(),
  status: SaleStatus.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().nonnegative().optional(),
});
export type ListSalesQuery = z.infer<typeof ListSalesQuery>;

export const ListSalesResponse = z.object({
  sales: z.array(SaleSummary),
  total: z.number().int().nonnegative(),
});
export type ListSalesResponse = z.infer<typeof ListSalesResponse>;

export const SaleResponse = z.object({ sale: SaleDetail });
export type SaleResponse = z.infer<typeof SaleResponse>;

export const SaleParams = z.object({ id: uuid });
export type SaleParams = z.infer<typeof SaleParams>;

// --- Receipt gaps (server-side detection) -----------------------------------

export const ReceiptGap = z.object({
  terminalId: uuid,
  /** The missing receipt sequence number for this terminal. */
  missingSeq: z.number().int().nonnegative(),
});
export type ReceiptGap = z.infer<typeof ReceiptGap>;

export const ListReceiptGapsQuery = z.object({ terminalId: uuid.optional() });
export type ListReceiptGapsQuery = z.infer<typeof ListReceiptGapsQuery>;
export const ListReceiptGapsResponse = z.object({ gaps: z.array(ReceiptGap) });
export type ListReceiptGapsResponse = z.infer<typeof ListReceiptGapsResponse>;

// --- Card-tender review (ADR-0011; EOD reconciliation feeds T25) -------------

export const CardTenderRow = z.object({
  id: uuid,
  saleId: uuid,
  tenderSeq: z.number().int(),
  approvalCode: z.string().nullish(),
  last4: z.string().nullish(),
  state: CardTenderState,
  voidReference: z.string().nullish(),
  authorisedBy: z.string().nullish(),
  amountMinor: minorAmount,
  currency,
  resolvedAt: isoTime.nullish(),
});
export type CardTenderRow = z.infer<typeof CardTenderRow>;

export const ListCardTendersQuery = z.object({
  state: CardTenderState.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().nonnegative().optional(),
});
export type ListCardTendersQuery = z.infer<typeof ListCardTendersQuery>;
export const ListCardTendersResponse = z.object({ cardTenders: z.array(CardTenderRow) });
export type ListCardTendersResponse = z.infer<typeof ListCardTendersResponse>;
