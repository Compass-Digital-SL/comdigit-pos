/**
 * Refund / return / reversal arithmetic (T24) — the one engine the POS (offline)
 * and the server (on `sale.reverse` / `return.complete` ingestion) both call so a
 * refund's quantities and money are computed once and only revalidated (CLAUDE.md
 * §3; sync-protocol C11). Pure and deterministic: no IO, exact bigint maths, no
 * float ever touches money.
 *
 * A reversal undoes a whole sale; a return undoes part of it and may happen more
 * than once. The invariant is **Σ returned quantity ≤ quantity sold** per line,
 * across every return (MASTER-PLAN §7). Refund amounts are prorated by the quantity
 * being returned against what is still refundable, so a sequence of partial returns
 * refunds the original exactly with no minor unit created or lost.
 */

import { money, mulRatio } from "../money.js";
import type { Rounding } from "../rounding.js";

/** A sale line as the refund engine needs it: sold vs already-returned quantity. */
export interface ReturnableLine {
  /** Quantity originally sold, in milli units. */
  readonly soldQtyMilli: bigint;
  /** Quantity already returned across all prior returns, in milli units. */
  readonly returnedQtyMilli: bigint;
}

/** How much of a line may still be returned (never negative), in milli units. */
export function returnableMilli(line: ReturnableLine): bigint {
  const remaining = line.soldQtyMilli - line.returnedQtyMilli;
  return remaining > 0n ? remaining : 0n;
}

/** Why a requested return quantity was refused, or `ok`. */
export type ReturnQtyCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "non_positive" | "exceeds_sold" };

/**
 * Guard a requested return quantity: it must be positive and not exceed what is
 * still returnable for the line. This is the enforcement point behind the
 * acceptance criterion "returned qty can never exceed sold qty across all returns"
 * — the server passes the line's running `returnedQtyMilli` from the persisted
 * return history (sync-protocol C11).
 */
export function checkReturnQty(requestedMilli: bigint, line: ReturnableLine): ReturnQtyCheck {
  if (requestedMilli <= 0n) return { ok: false, reason: "non_positive" };
  if (requestedMilli > returnableMilli(line)) return { ok: false, reason: "exceeds_sold" };
  return { ok: true };
}

/** The refundable money still on a line (original minus what earlier returns took). */
export interface RemainingAmounts {
  readonly netMinor: bigint;
  readonly taxMinor: bigint;
  readonly grossMinor: bigint;
}

/** The money a single return refunds for one line (minor units). */
export interface LineRefundAmounts {
  readonly netMinor: bigint;
  readonly taxMinor: bigint;
  readonly grossMinor: bigint;
}

/**
 * Prorate a line's remaining refundable amounts across the quantity being returned.
 * Returning all the remaining quantity refunds the remaining amounts exactly (the
 * last return clears the line to zero); a partial return prorates net and gross by
 * quantity (half-up) and keeps tax consistent as `gross - net`. Because the final
 * return always takes "all remaining", a run of partial returns sums to the
 * original with no drift.
 */
export function prorateRefund(args: {
  remaining: RemainingAmounts;
  remainingQtyMilli: bigint;
  requestedQtyMilli: bigint;
  currency: string;
  rounding?: Rounding;
}): LineRefundAmounts {
  const { remaining, remainingQtyMilli, requestedQtyMilli, currency } = args;
  const rounding = args.rounding ?? "half-up";
  if (requestedQtyMilli >= remainingQtyMilli || remainingQtyMilli <= 0n) {
    return {
      netMinor: remaining.netMinor,
      taxMinor: remaining.taxMinor,
      grossMinor: remaining.grossMinor,
    };
  }
  const net = mulRatio(
    money(remaining.netMinor, currency),
    requestedQtyMilli,
    remainingQtyMilli,
    rounding,
  );
  const gross = mulRatio(
    money(remaining.grossMinor, currency),
    requestedQtyMilli,
    remainingQtyMilli,
    rounding,
  );
  return { netMinor: net.minor, grossMinor: gross.minor, taxMinor: gross.minor - net.minor };
}

/** Sum the gross (money-to-customer) across a set of line refunds (minor units). */
export function refundGrossTotal(lines: readonly LineRefundAmounts[]): bigint {
  return lines.reduce((acc, l) => acc + l.grossMinor, 0n);
}

/** The tender kinds a refund can be paid out on (R1; mirrors {@link import("./tender.js").TenderKind}). */
export type RefundTenderKind = "cash" | "card" | "qr" | "bank" | "account" | "loyalty";

/** Why a refund tender was refused, or `ok`. */
export type RefundTenderCheck =
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: "non_positive" | "card_reference_required" };

/**
 * Validate a refund tender. A card refund must carry the bank-machine reference
 * (acceptance criterion "card refunds require a reference"); every refund amount
 * must be positive. Cash, QR, bank, account (store credit) and loyalty need no
 * reference here.
 */
export function validateRefundTender(t: {
  kind: RefundTenderKind;
  amountMinor: bigint;
  cardReference?: string | undefined;
}): RefundTenderCheck {
  if (t.amountMinor <= 0n) return { ok: false, reason: "non_positive" };
  if (t.kind === "card" && !(t.cardReference && t.cardReference.trim() !== "")) {
    return { ok: false, reason: "card_reference_required" };
  }
  return { ok: true };
}
