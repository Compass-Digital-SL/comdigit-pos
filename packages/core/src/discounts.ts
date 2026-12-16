/**
 * Discount calculation (T14). A discount is a percentage (ppm) or a fixed amount,
 * applied to a line or to the order. An **order** discount is allocated pro-rata
 * across the lines (by taxable base) with no cent lost, so per-line tax stays
 * correct. Role ceilings (T09, `@comdigit/modules`) decide when a discount needs
 * a manager override — this module reports `requires_override`; it never silently
 * caps the discount.
 *
 * The low-level ceiling check lives in discount.ts (shared with the POS and the
 * T09 override flow); this module computes the money and the effective rate.
 */

import { ceilingFor, type DiscountCeiling, type DiscountScope } from "./discount.js";
import { allocate, type Money, min, subtract } from "./money.js";
import { PPM } from "./rates.js";
import { type Rounding, roundRatio } from "./rounding.js";

/** A requested discount: a percentage in ppm, or a fixed money amount. */
export type Discount =
  | { readonly kind: "percent"; readonly ppm: number }
  | { readonly kind: "amount"; readonly amount: Money };

/**
 * The money value of a discount against `base`, never negative and never more
 * than `base` (a discount cannot exceed what it discounts).
 */
export function discountAmount(base: Money, discount: Discount, rounding: Rounding): Money {
  if (discount.kind === "percent") {
    if (discount.ppm < 0 || !Number.isInteger(discount.ppm)) {
      throw new RangeError(`invalid discount ppm: ${discount.ppm}`);
    }
    const raw = roundRatio(base.minor * BigInt(discount.ppm), PPM, rounding);
    const capped = raw > base.minor ? base.minor : raw < 0n ? 0n : raw;
    return { minor: capped, currency: base.currency };
  }
  if (discount.amount.currency !== base.currency) {
    throw new TypeError("discount currency mismatch");
  }
  if (discount.amount.minor < 0n) throw new RangeError("discount amount must be non-negative");
  return min(discount.amount, base);
}

/** The base net after applying a discount to it. */
export function applyDiscount(base: Money, discount: Discount, rounding: Rounding): Money {
  return subtract(base, discountAmount(base, discount, rounding));
}

/**
 * The effective rate (ppm) a discount represents against `base`, for the override
 * check. A percentage discount is its own ppm; a fixed amount is expressed as the
 * ppm of base it removes (rounded). A zero base yields 0.
 */
export function effectiveDiscountPpm(base: Money, discount: Discount, rounding: Rounding): number {
  if (discount.kind === "percent") return discount.ppm;
  if (base.minor === 0n) return 0;
  const amt = discountAmount(base, discount, rounding);
  return Number(roundRatio(amt.minor * PPM, base.minor, rounding));
}

/**
 * Whether a discount against `base` exceeds the operator's ceiling for its scope
 * and so needs a manager override.
 */
export function discountRequiresOverride(
  base: Money,
  discount: Discount,
  scope: DiscountScope,
  limits: DiscountCeiling,
  rounding: Rounding,
): boolean {
  const ppm = effectiveDiscountPpm(base, discount, rounding);
  return ppm > ceilingFor(limits, scope);
}

/**
 * Allocate a whole-order discount across lines pro-rata to each line's base, with
 * no minor unit lost or created ({@link allocate}). Returns one discount amount
 * per line, in order. An all-zero set of bases puts the discount on the first line.
 */
export function allocateOrderDiscount(orderDiscount: Money, lineBases: readonly Money[]): Money[] {
  if (lineBases.length === 0) return [];
  const weights = lineBases.map((b) => (b.minor < 0n ? 0n : b.minor));
  // Never allocate more than the sum of bases.
  const total = lineBases.reduce((acc, b) => acc + b.minor, 0n);
  const capped: Money =
    orderDiscount.minor > total
      ? { minor: total < 0n ? 0n : total, currency: orderDiscount.currency }
      : orderDiscount;
  return allocate(capped, weights);
}

/** The order-level discount money for a subtotal (percent or fixed). */
export function orderDiscountAmount(
  subtotal: Money,
  discount: Discount,
  rounding: Rounding,
): Money {
  return discountAmount(subtotal, discount, rounding);
}
