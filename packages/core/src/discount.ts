/**
 * Discount-limit rule (T09, acceptance "discount limit exceeded → requires an
 * override"). Pure domain logic, so it decides identically offline on the POS
 * and online in the API (CLAUDE.md). The full pricing/discount engine is T14;
 * this is the single hook it (and the POS) call to know when a requested
 * line/order discount exceeds the operator's role ceiling and must be gated by a
 * manager override.
 *
 * All rates are **parts-per-million** (ppm): 100% = 1_000_000, 5% = 50_000,
 * matching the role `DiscountLimits` carried in `@comdigit/modules`.
 */

export type DiscountScope = "line" | "order";

export interface DiscountRequest {
  scope: DiscountScope;
  /** Requested discount as ppm of the (line or order) price. */
  requestedPpm: number;
}

export interface DiscountCeiling {
  /** Max line discount the operator may apply unaided, ppm. */
  maxLinePpm: number;
  /** Max order discount the operator may apply unaided, ppm. */
  maxOrderPpm: number;
}

/** The ceiling that applies to a given discount scope. */
export function ceilingFor(limits: DiscountCeiling, scope: DiscountScope): number {
  return scope === "line" ? limits.maxLinePpm : limits.maxOrderPpm;
}

/**
 * True when the requested discount is above the operator's ceiling for its
 * scope, i.e. it may only proceed with a manager override. A request at or below
 * the ceiling is allowed; a negative or NaN request is treated as exceeding (it
 * is not a valid unaided discount).
 */
export function discountExceedsLimit(req: DiscountRequest, limits: DiscountCeiling): boolean {
  const requested = req.requestedPpm;
  if (!Number.isFinite(requested) || requested < 0) return true;
  return requested > ceilingFor(limits, req.scope);
}
