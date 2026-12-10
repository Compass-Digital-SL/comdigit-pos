/**
 * Inventory ledger arithmetic (T17; ADR-0007 C1, ADR-0008). Stock is an
 * **append-only ledger** of signed movements; the on-hand level for a variant at
 * a location is the *sum* of its movement quantities, and the weighted-average
 * unit cost is recomputed on each cost-bearing receipt. These are the pure rules
 * the server applies in SQL and the offline POS reuses, so a level derived on a
 * terminal and a level derived on the server always agree.
 *
 * Quantities are integer **milli units** (`qty_milli`, thousandths — 1.5 kg =
 * 1500), signed: a receipt/return/transfer-in is positive, a sale/transfer-out
 * negative. Money is integer **minor units** as `bigint` (no floats, ever —
 * ADR-0008). Weighted-average intermediates multiply a quantity by a cost, which
 * overflows `Number.MAX_SAFE_INTEGER` well within real catalogue sizes, so the
 * cost maths is done in `bigint`.
 */

/** A single ledger movement's signed quantity (integer milli units). */
export interface StockMovementQty {
  /** Signed quantity in milli units; positive adds stock, negative removes it. */
  qtyMilli: number;
}

/**
 * The on-hand level is the sum of movement quantities — nothing else. This is
 * the invariant the nightly verification job and the "levels always equal the
 * ledger sum" property test check: replaying the ledger must reproduce the
 * stored level exactly.
 */
export function sumQtyMilli(movements: readonly StockMovementQty[]): number {
  let total = 0;
  for (const m of movements) total += m.qtyMilli;
  return total;
}

/** Integer division of a non-negative numerator, rounded half-up (half away from zero). */
function divRoundHalfUp(numerator: bigint, denominator: bigint): bigint {
  if (denominator <= 0n) throw new Error("denominator must be positive");
  const q = numerator / denominator;
  const r = numerator % denominator;
  return r * 2n >= denominator ? q + 1n : q;
}

/**
 * The new weighted-average unit cost (minor units) after receiving
 * `recvQtyMilli` units at `recvUnitMinor` each into an existing on-hand of
 * `prevQtyMilli` units averaging `prevAvgMinor`.
 *
 *   newAvg = round( (prevQty·prevAvg + recvQty·recvCost) / (prevQty + recvQty) )
 *
 * The milli scale cancels between numerator and denominator, so the result is a
 * per-unit minor-unit cost. Rounding is half-up, matching Postgres `round()` on
 * a non-negative `numeric`, so the SQL path and this function agree.
 *
 * Edge cases: a receipt of zero quantity, or one that leaves total on-hand ≤ 0
 * (e.g. receiving against a negative/oversold level), leaves the average
 * unchanged — there is no meaningful average to spread the cost over. The first
 * receipt into an empty level (prevQty = 0) yields exactly `recvUnitMinor`.
 */
export function weightedAverageCost(
  prevQtyMilli: number,
  prevAvgMinor: bigint,
  recvQtyMilli: number,
  recvUnitMinor: bigint,
): bigint {
  if (recvUnitMinor < 0n) throw new Error("receipt unit cost must not be negative");
  if (recvQtyMilli <= 0) return prevAvgMinor;
  const totalQty = prevQtyMilli + recvQtyMilli;
  if (totalQty <= 0) return prevAvgMinor;
  const prevQ = BigInt(prevQtyMilli);
  const recvQ = BigInt(recvQtyMilli);
  const value = prevQ * prevAvgMinor + recvQ * recvUnitMinor;
  return divRoundHalfUp(value, BigInt(totalQty));
}

/** A stock-level reading: whether it is at or below its reorder point. */
export function isLowStock(
  qtyMilli: number,
  reorderPointMilli: number | null | undefined,
): boolean {
  if (reorderPointMilli === null || reorderPointMilli === undefined) return false;
  return qtyMilli <= reorderPointMilli;
}

/** Oversell policy for a tenant (ADR-0007 C1): allow and flag, or warn. */
export type OversellPolicy = "allow" | "warn";

/**
 * Decide whether a quantity may be removed from stock given the policy and the
 * on-hand level. `warn` blocks going negative (the caller surfaces it so an
 * operator can confirm); `allow` (default) always permits and the resulting
 * negative level is reported in the negative-stock list. Online adjustments use
 * this; offline the terminal applies the same rule against its last-synced level.
 */
export function wouldOversell(qtyOnHandMilli: number, removeMilli: number): boolean {
  return qtyOnHandMilli - removeMilli < 0;
}
