/**
 * Quantities (ADR-0008, T14). A quantity is a decimal with three places
 * (`numeric(14,3)` in Postgres: kg, m, l). In TypeScript it is a fixed-point
 * integer of **thousandths** (`qty_milli`) held as a `bigint`, so a decimal
 * quantity never becomes a float. Parse/format convert to and from the
 * `numeric` string the DB and contracts carry.
 */

import type { Money } from "./money.js";
import { type Rounding, roundRatio } from "./rounding.js";

/** One whole unit in milli. */
export const QTY_SCALE = 1000n;

/** A quantity as integer thousandths. */
export interface Qty {
  readonly milli: bigint;
}

/** Build a Qty from integer thousandths. */
export function qtyMilli(milli: bigint | number): Qty {
  if (typeof milli === "number") {
    if (!Number.isSafeInteger(milli))
      throw new RangeError(`qty milli not a safe integer: ${milli}`);
    return { milli: BigInt(milli) };
  }
  return { milli };
}

/** Build a Qty from a whole count of units. */
export function qtyUnits(units: bigint | number): Qty {
  return qtyMilli((typeof units === "number" ? BigInt(units) : units) * QTY_SCALE);
}

/**
 * Parse a decimal quantity string (e.g. "1.5", "0.250", "3") to Qty. Up to three
 * decimal places; more is an error (a quantity cannot be finer than milli).
 */
export function parseQty(input: string): Qty {
  const m = /^(-?)(\d+)(?:\.(\d{1,3}))?$/.exec(input.trim());
  if (!m) throw new RangeError(`invalid quantity: ${input}`);
  const sign = m[1] === "-" ? -1n : 1n;
  const whole = BigInt(m[2] ?? "0");
  const frac = (m[3] ?? "").padEnd(3, "0");
  return { milli: sign * (whole * QTY_SCALE + BigInt(frac)) };
}

/** Format a Qty as a `numeric(14,3)` decimal string, trailing zeros kept. */
export function formatQty(q: Qty): string {
  const neg = q.milli < 0n;
  const abs = neg ? -q.milli : q.milli;
  const whole = abs / QTY_SCALE;
  const frac = (abs % QTY_SCALE).toString().padStart(3, "0");
  return `${neg ? "-" : ""}${whole}.${frac}`;
}

export function isWhole(q: Qty): boolean {
  return q.milli % QTY_SCALE === 0n;
}

export function isPositive(q: Qty): boolean {
  return q.milli > 0n;
}

/**
 * Line amount = unit price × quantity. The unit price is per **one** whole unit;
 * multiplying by `milli / 1000` rounds the fractional-unit amount to whole minor
 * units with the given mode. Exact integer maths throughout.
 */
export function multiplyMoney(unitPrice: Money, q: Qty, rounding: Rounding): Money {
  return {
    minor: roundRatio(unitPrice.minor * q.milli, QTY_SCALE, rounding),
    currency: unitPrice.currency,
  };
}
