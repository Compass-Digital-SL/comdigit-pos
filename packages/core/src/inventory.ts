/**
 * Inventory domain logic (T17; ADR-0008 — rules that must agree offline and
 * online live in `@comdigit/core`, pure and IO-free). The stock ledger, its
 * derived levels and the weighted-average cost are maintained by the API
 * service, but the *arithmetic* that must be identical on a terminal and on the
 * server — the weighted-average cost update, the oversell decision and IMEI
 * validation — is defined once here and unit/property tested.
 *
 * All quantity maths is on `bigint` thousandths (`qty_milli`, see qty.ts) and all
 * money is `bigint` minor units (see money.ts). No float ever touches stock or
 * cost.
 */

import { type Rounding, roundRatio } from "./rounding.js";

// ---------------------------------------------------------------------------
// Movement reasons
// ---------------------------------------------------------------------------

/**
 * Why a stock movement happened. The ledger is append-only; a correction is a
 * new `reversal` row, never an edit (data-model.md "ledgers are append-only").
 */
export type MovementReason =
  | "opening"
  | "sale"
  | "return"
  | "adjustment"
  | "transfer_out"
  | "transfer_in"
  | "grn"
  | "supplier_return"
  | "count_variance"
  | "reversal";

export const MOVEMENT_REASONS: readonly MovementReason[] = [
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
];

/**
 * A receipt brings stock *in* at a known unit cost and so updates the weighted-
 * average cost: an opening balance, a goods-received note, or a transfer in.
 * Sales, returns, adjustments and variances do not change the average cost (an
 * issue leaves the average of what remains unchanged); a return to stock re-adds
 * at the current average, not at a new cost.
 */
export function isReceiptReason(reason: MovementReason): boolean {
  return reason === "opening" || reason === "grn" || reason === "transfer_in";
}

// ---------------------------------------------------------------------------
// Weighted-average cost
// ---------------------------------------------------------------------------

/** The cost state of a variant at a location: on-hand quantity and unit average. */
export interface CostState {
  /** On-hand quantity in milli units (thousandths). */
  readonly onHandMilli: bigint;
  /** Weighted-average cost of one whole unit, in minor units. */
  readonly avgCostMinor: bigint;
}

/** A receipt that updates the average: quantity in and its per-unit cost. */
export interface CostReceipt {
  /** Quantity received, in milli units (> 0). */
  readonly qtyMilli: bigint;
  /** Cost of one whole unit received, in minor units (≥ 0). */
  readonly unitCostMinor: bigint;
}

/**
 * Update the weighted-average cost on a receipt. The new average is the total
 * value (previous on-hand × previous average + received × received cost) over
 * the total quantity, rounded to whole minor units. Quantity is a weight, so its
 * milli scale cancels and the arithmetic stays exact `bigint` division with an
 * explicit rounding mode (default half-up). The first receipt into an empty
 * position adopts the receipt's unit cost exactly; a zero-quantity receipt
 * leaves the average unchanged.
 *
 * Only the *average cost* is returned here — the on-hand quantity is maintained
 * by the level upsert in the same transaction, so the caller computes the new
 * on-hand itself and need not trust a derived figure.
 */
export function weightedAverageCost(
  prev: CostState,
  receipt: CostReceipt,
  rounding: Rounding = "half-up",
): bigint {
  if (receipt.qtyMilli < 0n) throw new RangeError("receipt quantity must be ≥ 0");
  if (receipt.unitCostMinor < 0n) throw new RangeError("receipt unit cost must be ≥ 0");

  // A negative on-hand (oversold) carries no meaningful cost weight; treat the
  // receipt as the new basis so the average cannot be dragged by a phantom
  // negative quantity.
  const prevQty = prev.onHandMilli > 0n ? prev.onHandMilli : 0n;
  const totalQty = prevQty + receipt.qtyMilli;
  if (totalQty <= 0n) return prev.avgCostMinor;

  const totalValue = prevQty * prev.avgCostMinor + receipt.qtyMilli * receipt.unitCostMinor;
  return roundRatio(totalValue, totalQty, rounding);
}

// ---------------------------------------------------------------------------
// Oversell policy
// ---------------------------------------------------------------------------

/**
 * The tenant's oversell policy (sync-protocol.md C1). `allow` (default) always
 * lets a sale proceed and merely flags a resulting negative balance for the
 * negative-stock report; `warn` is the same server-side (the ledger is the truth
 * and the server never silently rewrites a completed sale) but marks the line so
 * the terminal can warn the cashier using its last-synced level.
 */
export type OversellPolicy = "allow" | "warn";

export interface OversellOutcome {
  /** The on-hand balance after applying the movement (may be negative). */
  readonly resultingMilli: bigint;
  /** The movement takes the balance below zero. */
  readonly negative: boolean;
  /** The movement should be flagged for review (oversold under this policy). */
  readonly flagged: boolean;
}

/**
 * Evaluate a stock movement against the oversell policy. `deltaMilli` is signed
 * (a sale is negative). Neither policy blocks — a recorded movement is a fact —
 * so this reports the resulting balance and whether the line is an oversell to
 * flag; only a negative *result caused by an outbound movement* is an oversell.
 */
export function evaluateOversell(
  availableMilli: bigint,
  deltaMilli: bigint,
  _policy: OversellPolicy,
): OversellOutcome {
  const resultingMilli = availableMilli + deltaMilli;
  const negative = resultingMilli < 0n;
  // Only an outbound movement (delta < 0) that ends negative is an oversell.
  const flagged = negative && deltaMilli < 0n;
  return { resultingMilli, negative, flagged };
}

// ---------------------------------------------------------------------------
// Serial / IMEI validation
// ---------------------------------------------------------------------------

/** How a unit is identified: a free-form serial, or a 15-digit IMEI (Luhn). */
export type SerialType = "serial" | "imei";

/** The Luhn checksum (mod-10) used by IMEI. Input must be digits only. */
export function luhnValid(digits: string): boolean {
  if (!/^\d+$/.test(digits)) return false;
  let sum = 0;
  let double = false;
  for (let i = digits.length - 1; i >= 0; i--) {
    let d = digits.charCodeAt(i) - 48;
    if (double) {
      d *= 2;
      if (d > 9) d -= 9;
    }
    sum += d;
    double = !double;
  }
  return sum % 10 === 0;
}

/**
 * Validate an IMEI: exactly 15 digits with a valid Luhn check digit. The POS and
 * the API both call this when a product is serialised as IMEI, so an invalid
 * IMEI is rejected identically offline and online.
 */
export function isValidImei(value: string): boolean {
  const trimmed = value.trim();
  return /^\d{15}$/.test(trimmed) && luhnValid(trimmed);
}

/**
 * Validate an identifier for its serial type. A `serial` is any non-empty,
 * reasonably bounded printable string; an `imei` must pass {@link isValidImei}.
 */
export function isValidSerialNumber(value: string, type: SerialType): boolean {
  const trimmed = value.trim();
  if (type === "imei") return isValidImei(trimmed);
  return trimmed.length >= 1 && trimmed.length <= 128;
}
