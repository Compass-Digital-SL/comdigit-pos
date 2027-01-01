/**
 * Payment draft and sale-command assembly for the pay screen (T23).
 *
 * The *arithmetic* lives in `@comdigit/core` ({@link settle}, {@link cardDetail},
 * {@link validateCardTender}) — the single engine the server re-runs on ingestion
 * (ADR-0008, sync-protocol §1.4) — so the terminal and the server always agree on
 * the payable, the cash rounding and the change. This module owns the **pay draft**:
 * the list of tenders the cashier has taken, the pure reducers over it, and the
 * assembly of the `sale.complete` command (sync-protocol §5) from the priced cart
 * and the settled tenders. No IO, no DOM — the whole thing is unit-testable.
 */

import type { SaleCompletePayload, SaleLineInput, WireDiscount } from "@comdigit/contracts";
import {
  type CardTenderDetail,
  type CartTotals,
  type CashRoundingStep,
  type Discount,
  type Settlement,
  settle,
  type Tender,
  type TenderKind,
} from "@comdigit/core";
import type { SaleDraft, SaleLine } from "../sell/types.js";

const UNIT = 1000n;

/** Mint a local tender id; injected in tests for determinism. */
export type IdFactory = () => string;

/** Build a non-card tender for `amountMinor` (minor units). */
export function makeTender(
  id: string,
  kind: Exclude<TenderKind, "card">,
  amountMinor: bigint,
  currency: string,
  extra: { pointsRedeemed?: bigint; customerId?: string } = {},
): Tender {
  return {
    id,
    kind,
    amountMinor,
    currency,
    ...(extra.pointsRedeemed !== undefined ? { pointsRedeemed: extra.pointsRedeemed } : {}),
    ...(extra.customerId !== undefined ? { customerId: extra.customerId } : {}),
  };
}

/** Build a card tender carrying the ADR-0011 safeguard detail. */
export function makeCardTender(
  id: string,
  amountMinor: bigint,
  currency: string,
  card: CardTenderDetail,
): Tender {
  return { id, kind: "card", amountMinor, currency, card };
}

/** Append a tender. */
export function addTender(tenders: readonly Tender[], tender: Tender): Tender[] {
  return [...tenders, tender];
}

/** Remove the last tender (Backspace); a no-op on an empty list. */
export function removeLastTender(tenders: readonly Tender[]): Tender[] {
  return tenders.slice(0, -1);
}

/** Remove a tender by id. */
export function removeTender(tenders: readonly Tender[], id: string): Tender[] {
  return tenders.filter((t) => t.id !== id);
}

/** The current settlement picture for a priced cart and its tenders. */
export function paySettlement(
  totals: CartTotals,
  tenders: readonly Tender[],
  cashRoundingStep: CashRoundingStep = 1,
): Settlement {
  return settle(totals.total.minor, tenders, cashRoundingStep);
}

/** Map a core {@link Discount} to the JSON-safe wire discount. */
function toWireDiscount(d: Discount | undefined): WireDiscount | undefined {
  if (!d) return undefined;
  if (d.kind === "percent") return { kind: "percent", ppm: d.ppm };
  return { kind: "amount", amountMinor: Number(d.amount.minor) };
}

/** Map one draft line to the wire {@link SaleLineInput}, including stock splits. */
function toSaleLine(line: SaleLine): SaleLineInput {
  const unitPriceMinor = line.priceOverrideMinor ?? line.basePriceMinor;
  const baseQtyMilli = Number((line.qtyMilli * line.factorMilli) / UNIT);
  const wire = toWireDiscount(line.lineDiscount);
  return {
    lineId: line.lineId,
    variantId: line.variantId,
    productId: line.productId,
    categoryId: line.categoryId,
    name: line.name,
    unitId: line.unitId,
    qtyMilli: Number(line.qtyMilli),
    baseQtyMilli,
    unitPriceMinor,
    taxClassId: line.taxClassId,
    ...(wire ? { lineDiscount: wire } : {}),
    ...(line.mrpMinor !== null ? { mrpMinor: line.mrpMinor } : {}),
    ...(line.batch.length > 0
      ? {
          batch: line.batch.map((b) => ({
            batchId: b.batchId,
            qtyMilli: Number(b.qtyMilli),
            ...(b.expiry !== null ? { expiry: b.expiry } : {}),
            ...(b.mrpOverrideMinor !== null ? { mrpOverrideMinor: b.mrpOverrideMinor } : {}),
          })),
        }
      : {}),
    ...(line.serials.length > 0
      ? { serials: line.serials.map((s) => ({ value: s.value, type: s.type })) }
      : {}),
  };
}

/** The sale number for a receipt: `<prefix>-<terminalCode>-<seq>` (6-digit seq). */
export function receiptNumber(prefix: string, terminalCode: string, seq: number): string {
  return `${prefix}-${terminalCode}-${String(seq).padStart(6, "0")}`;
}

/** A `sale.complete` command ready for the outbox (sync-protocol §2/§5). */
export interface SaleCompleteCommand {
  readonly commandId: string;
  readonly type: "sale.complete";
  readonly occurredAt: string;
  readonly payload: SaleCompletePayload;
}

export interface BuildSaleArgs {
  readonly saleId: string;
  readonly commandId: string;
  readonly draft: SaleDraft;
  readonly totals: CartTotals;
  readonly tenders: readonly Tender[];
  readonly settlement: Settlement;
  readonly terminalId: string;
  readonly locationId: string;
  readonly receiptNo: string;
  readonly receiptSeq: number;
  readonly businessDate: string;
  /** The open shift the sale is rung up in. */
  readonly shiftId?: string;
  readonly occurredAt: string;
  readonly pricingMode: "inclusive" | "exclusive";
  readonly cashRoundingStep?: CashRoundingStep;
  readonly taxRates?: SaleCompletePayload["taxRates"];
  /** C8 context: the attached customer's available credit at last sync. */
  readonly availableCreditMinor?: number;
}

/**
 * Assemble the `sale.complete` command from a priced, settled sale. The totals are
 * the terminal's declared amounts (what the customer paid); the server recomputes
 * and flags any disagreement rather than rewriting them (sync-protocol §1.4).
 */
export function buildSaleComplete(args: BuildSaleArgs): SaleCompleteCommand {
  const { draft, totals, settlement, tenders } = args;
  const loyaltyRedeemed = tenders.reduce(
    (acc, t) => (t.kind === "loyalty" ? acc + Number(t.pointsRedeemed ?? 0n) : acc),
    0,
  );
  const payload: SaleCompletePayload = {
    saleId: args.saleId,
    receiptNo: args.receiptNo,
    receiptSeq: args.receiptSeq,
    terminalId: args.terminalId,
    locationId: args.locationId,
    channel: "pos",
    businessDate: args.businessDate,
    ...(args.shiftId ? { shiftId: args.shiftId } : {}),
    occurredAt: args.occurredAt,
    currency: draft.currency,
    pricingMode: args.pricingMode,
    ...(args.cashRoundingStep ? { cashRoundingStep: args.cashRoundingStep } : {}),
    taxRates: args.taxRates ?? [],
    lines: draft.lines.map(toSaleLine),
    ...(draft.orderDiscount ? { orderDiscount: toWireDiscount(draft.orderDiscount) } : {}),
    tenders: tenders.map((t) => ({
      kind: t.kind,
      amountMinor: Number(t.amountMinor),
      ...(t.card
        ? {
            card: {
              state: t.card.state,
              ...(t.card.approvalCode ? { approvalCode: t.card.approvalCode } : {}),
              ...(t.card.last4 ? { last4: t.card.last4 } : {}),
              ...(t.card.voidReference ? { voidReference: t.card.voidReference } : {}),
              ...(t.card.authorisedBy ? { authorisedBy: t.card.authorisedBy } : {}),
            },
          }
        : {}),
      ...(t.pointsRedeemed !== undefined ? { pointsRedeemed: Number(t.pointsRedeemed) } : {}),
      ...(t.customerId !== undefined ? { customerId: t.customerId } : {}),
    })),
    ...(draft.customer
      ? { customerId: draft.customer.customerId, customerName: draft.customer.name }
      : {}),
    totals: {
      subtotalMinor: Number(totals.subtotal.minor),
      lineDiscountMinor: Number(totals.lineDiscountTotal.minor),
      orderDiscountMinor: Number(totals.orderDiscountTotal.minor),
      netMinor: Number(totals.net.minor),
      taxTotalMinor: Number(totals.taxTotal.minor),
      totalMinor: Number(totals.total.minor),
      cashRoundingMinor: Number(settlement.cashRoundingMinor),
      payableMinor: Number(settlement.payableMinor),
      changeMinor: Number(settlement.changeMinor),
      loyaltyEarned: Number(totals.loyaltyPoints),
      loyaltyRedeemed,
    },
    ...(args.availableCreditMinor !== undefined
      ? { availableCreditMinor: args.availableCreditMinor }
      : {}),
  };
  return { commandId: args.commandId, type: "sale.complete", occurredAt: args.occurredAt, payload };
}
