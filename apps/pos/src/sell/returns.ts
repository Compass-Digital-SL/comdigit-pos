/**
 * Reverse / return command assembly for the POS (T24).
 *
 * The refund *arithmetic* lives in `@comdigit/core` ({@link prorateRefund},
 * {@link checkReturnQty}, {@link validateRefundTender}) — the single engine the
 * server re-runs on ingestion (sync-protocol §1.4, C11) — so the terminal and the
 * server agree on what is refundable. This module owns command assembly: turning a
 * loaded completed sale plus the cashier's selections into a `sale.reverse` or
 * `return.complete` command for the outbox (sync-protocol §5). No IO, no DOM — fully
 * unit-testable.
 */

import type { ReturnCompletePayload, SaleReversePayload, TenderKind } from "@comdigit/contracts";
import { checkReturnQty, prorateRefund, validateRefundTender } from "@comdigit/core";

/** One line of a completed sale as loaded for a return (server read model, wire ints). */
export interface LoadedSaleLine {
  readonly lineNo: number;
  readonly variantId: string;
  readonly productId?: string | null;
  readonly name?: string | null;
  /** Quantity originally sold, milli units. */
  readonly qtyMilli: number;
  /** Quantity already returned across prior returns (last-synced), milli units. */
  readonly returnedMilli?: number;
  readonly netMinor: number;
  readonly taxMinor: number;
  readonly grossMinor: number;
  readonly batch?: readonly { batchId: string; qtyMilli: number }[];
  readonly serials?: readonly string[];
}

/** One tender that settled a sale (for mirroring a reversal's refund). */
export interface LoadedSaleTender {
  readonly kind: TenderKind;
  readonly amountMinor: number;
  readonly customerId?: string | null;
}

/** A completed sale loaded for reversal or return (from the server read model). */
export interface LoadedSale {
  readonly saleId: string;
  readonly terminalId: string;
  readonly locationId: string;
  readonly currency: string;
  readonly lines: readonly LoadedSaleLine[];
  readonly tenders: readonly LoadedSaleTender[];
  /** Cash handed back as change: the drawer kept the cash tendered less this. */
  readonly changeMinor: number;
  readonly customerId?: string | null;
  readonly loyaltyEarned?: number;
}

/** The tender kinds a refund is paid out on (cash out of drawer, card refund, …). */
const REFUNDABLE_TENDERS: ReadonlySet<TenderKind> = new Set(["cash", "card", "qr", "bank"]);

/** A `sale.reverse` command ready for the outbox. */
export interface SaleReverseCommand {
  readonly commandId: string;
  readonly type: "sale.reverse";
  readonly occurredAt: string;
  readonly payload: SaleReversePayload;
}

/** A `return.complete` command ready for the outbox. */
export interface ReturnCompleteCommand {
  readonly commandId: string;
  readonly type: "return.complete";
  readonly occurredAt: string;
  readonly payload: ReturnCompletePayload;
}

export interface ReverseArgs {
  readonly reverseId: string;
  readonly commandId: string;
  readonly sale: LoadedSale;
  readonly reason: string;
  readonly terminalId: string;
  readonly locationId: string;
  readonly businessDate: string;
  /** The open shift the refund is paid from. */
  readonly shiftId?: string;
  readonly occurredAt: string;
  /** Bank-machine refund reference, required when the sale had a card tender. */
  readonly cardReference?: string;
  /** Manager staff id when the operator lacked `sales.reverse` (audited). */
  readonly authorisedBy?: string;
  /** Manual reference when reversing another terminal's sale offline (C11). */
  readonly offlineReference?: string;
}

export type ReverseBuild =
  | { readonly ok: true; readonly command: SaleReverseCommand }
  | {
      readonly ok: false;
      readonly reason: "card_reference_required" | "cross_terminal_reference_required";
    };

/**
 * Assemble a full {@link SaleReverseCommand}. The refund mirrors the sale's own
 * money-back tenders (cash less the change given, card refund with its reference);
 * credit and loyalty are reversed server-side from the original sale, so they are not
 * refund tenders here. Reversing another terminal's sale offline needs a manual reference (C11).
 */
export function buildReverse(args: ReverseArgs): ReverseBuild {
  const sameTerminal = args.sale.terminalId === args.terminalId;
  if (!sameTerminal && !args.offlineReference) {
    return { ok: false, reason: "cross_terminal_reference_required" };
  }
  const refunds: SaleReversePayload["refunds"] = [];
  let change = args.sale.changeMinor;
  for (const t of args.sale.tenders) {
    if (!REFUNDABLE_TENDERS.has(t.kind)) continue;
    // Change only ever comes out of cash, possibly out of more than one cash tender.
    const given = t.kind === "cash" ? Math.min(change, t.amountMinor) : 0;
    change -= given;
    const amountMinor = t.amountMinor - given;
    if (amountMinor <= 0) continue;
    const cardReference = t.kind === "card" ? args.cardReference : undefined;
    const check = validateRefundTender({
      kind: t.kind,
      amountMinor: BigInt(amountMinor),
      cardReference,
    });
    if (!check.ok) return { ok: false, reason: "card_reference_required" };
    refunds.push({
      kind: t.kind,
      amountMinor,
      ...(cardReference ? { cardReference } : {}),
    });
  }
  const payload: SaleReversePayload = {
    saleId: args.reverseId,
    originalSaleId: args.sale.saleId,
    terminalId: args.terminalId,
    locationId: args.locationId,
    reason: args.reason,
    businessDate: args.businessDate,
    ...(args.shiftId ? { shiftId: args.shiftId } : {}),
    occurredAt: args.occurredAt,
    currency: args.sale.currency,
    refunds,
    ...(args.authorisedBy ? { authorisedBy: args.authorisedBy } : {}),
    ...(args.offlineReference ? { offlineReference: args.offlineReference } : {}),
  };
  return {
    ok: true,
    command: {
      commandId: args.commandId,
      type: "sale.reverse",
      occurredAt: args.occurredAt,
      payload,
    },
  };
}

/** The cashier's selection for one returned line. */
export interface ReturnSelection {
  readonly saleLineNo: number;
  readonly qtyMilli: number;
  readonly disposition: "restock" | "writeoff";
  readonly writeoffReason?: string;
  /** Serials handed back, with where each goes. */
  readonly serials?: readonly { value: string; disposition: "returned" | "rma" | "written_off" }[];
}

export interface ReturnArgs {
  readonly returnId: string;
  readonly commandId: string;
  readonly sale?: LoadedSale;
  readonly blind?: boolean;
  readonly blindLines?: readonly {
    variantId: string;
    name?: string;
    qtyMilli: number;
    grossMinor: number;
    disposition: "restock" | "writeoff";
    writeoffReason?: string;
  }[];
  readonly selections?: readonly ReturnSelection[];
  readonly reason: string;
  readonly terminalId: string;
  readonly locationId: string;
  readonly currency: string;
  readonly businessDate: string;
  /** The open shift the refund is paid from. */
  readonly shiftId?: string;
  readonly occurredAt: string;
  /** The refund method chosen by the cashier (one payout for the whole return). */
  readonly refund: { kind: TenderKind; cardReference?: string; customerId?: string };
  readonly customerId?: string;
  readonly authorisedBy?: string;
}

export type ReturnBuild =
  | {
      readonly ok: true;
      readonly command: ReturnCompleteCommand;
      readonly refundTotalMinor: number;
    }
  | {
      readonly ok: false;
      readonly reason: "non_positive" | "exceeds_sold" | "card_reference_required" | "no_lines";
      readonly saleLineNo?: number;
    };

/**
 * Assemble a {@link ReturnCompleteCommand} for a receipted (or blind) return. Each
 * line's refund is prorated from what is still refundable; the total is paid out on
 * the single chosen refund tender (a card refund needs its reference). Quantities
 * are checked against the line's remaining returnable using the last-synced figures;
 * the server re-validates against all returns (sync-protocol C11, AC #1).
 */
export function buildReturn(args: ReturnArgs): ReturnBuild {
  const lines: ReturnCompletePayload["lines"] = [];
  let refundTotalMinor = 0;

  if (args.blind) {
    for (const bl of args.blindLines ?? []) {
      if (bl.qtyMilli <= 0) return { ok: false, reason: "non_positive" };
      lines.push({
        variantId: bl.variantId,
        ...(bl.name ? { name: bl.name } : {}),
        qtyMilli: bl.qtyMilli,
        disposition: bl.disposition,
        ...(bl.writeoffReason ? { writeoffReason: bl.writeoffReason } : {}),
      });
      refundTotalMinor += bl.grossMinor;
    }
  } else {
    const sale = args.sale;
    if (!sale) return { ok: false, reason: "no_lines" };
    for (const sel of args.selections ?? []) {
      const orig = sale.lines.find((l) => l.lineNo === sel.saleLineNo);
      if (!orig) continue;
      const soldQtyMilli = BigInt(orig.qtyMilli);
      const returnedQtyMilli = BigInt(orig.returnedMilli ?? 0);
      const check = checkReturnQty(BigInt(sel.qtyMilli), { soldQtyMilli, returnedQtyMilli });
      if (!check.ok) return { ok: false, reason: check.reason, saleLineNo: sel.saleLineNo };
      const remainingQty = soldQtyMilli - returnedQtyMilli;
      const amounts = prorateRefund({
        remaining: {
          netMinor: BigInt(orig.netMinor),
          taxMinor: BigInt(orig.taxMinor),
          grossMinor: BigInt(orig.grossMinor),
        },
        remainingQtyMilli: remainingQty,
        requestedQtyMilli: BigInt(sel.qtyMilli),
        currency: args.currency,
      });
      // The stored batch allocation is for the whole sold quantity, so it may be
      // attached only when this return takes the entire untouched line — otherwise
      // the server would restock the full sold quantity for a partial return. For a
      // partial (or already-partly-returned) line we omit the batch and the server
      // restocks the returned quantity without batch attribution (FEFO restore to
      // the exact batch is a full-line / reversal guarantee, not a partial one).
      const fullUntouchedLine = returnedQtyMilli === 0n && BigInt(sel.qtyMilli) === soldQtyMilli;
      lines.push({
        saleLineNo: sel.saleLineNo,
        variantId: orig.variantId,
        ...(orig.productId ? { productId: orig.productId } : {}),
        ...(orig.name ? { name: orig.name } : {}),
        qtyMilli: sel.qtyMilli,
        disposition: sel.disposition,
        ...(sel.writeoffReason ? { writeoffReason: sel.writeoffReason } : {}),
        ...(fullUntouchedLine && orig.batch && orig.batch.length > 0
          ? { batch: orig.batch.map((b) => ({ ...b })) }
          : {}),
        ...(sel.serials && sel.serials.length > 0
          ? { serials: sel.serials.map((s) => ({ ...s })) }
          : {}),
      });
      refundTotalMinor += Number(amounts.grossMinor);
    }
  }

  if (lines.length === 0) return { ok: false, reason: "no_lines" };

  const tenderCheck = validateRefundTender({
    kind: args.refund.kind,
    amountMinor: BigInt(refundTotalMinor),
    cardReference: args.refund.cardReference,
  });
  if (!tenderCheck.ok) {
    return tenderCheck.reason === "card_reference_required"
      ? { ok: false, reason: "card_reference_required" }
      : { ok: false, reason: "non_positive" };
  }

  const customerId = args.customerId ?? args.sale?.customerId ?? undefined;
  const payload: ReturnCompletePayload = {
    saleId: args.returnId,
    ...(args.sale && !args.blind ? { originalSaleId: args.sale.saleId } : {}),
    blind: args.blind ?? false,
    terminalId: args.terminalId,
    locationId: args.locationId,
    reason: args.reason,
    businessDate: args.businessDate,
    ...(args.shiftId ? { shiftId: args.shiftId } : {}),
    occurredAt: args.occurredAt,
    currency: args.currency,
    lines,
    refunds: [
      {
        kind: args.refund.kind,
        amountMinor: refundTotalMinor,
        ...(args.refund.cardReference ? { cardReference: args.refund.cardReference } : {}),
        ...(args.refund.customerId ? { customerId: args.refund.customerId } : {}),
      },
    ],
    ...(customerId ? { customerId } : {}),
    loyaltyReversed: 0,
    ...(args.authorisedBy ? { authorisedBy: args.authorisedBy } : {}),
  };
  return {
    ok: true,
    command: {
      commandId: args.commandId,
      type: "return.complete",
      occurredAt: args.occurredAt,
      payload,
    },
    refundTotalMinor,
  };
}
