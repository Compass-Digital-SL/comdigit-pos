/**
 * Money arithmetic for the shared domain core (ADR-0008, T14).
 *
 * Money is an integer count of **minor units** (cents) held as a `bigint`, paired
 * with an ISO-4217 currency code (default LKR). There is **no floating point**:
 * every operation is exact integer arithmetic, so the POS (offline) and the
 * server compute byte-identical results. A lint rule (scripts/lint/no-float-money.mjs)
 * bans `Number`/`parseFloat`/`toFixed`/`Math.*` on money so the type cannot be
 * widened back to a float.
 *
 * Minor units are carried across the wire (contracts, DB) as JSON-safe integers;
 * convert with {@link toMinor}/{@link fromMinor} at the boundary, never inside a
 * calculation.
 */

import { PPM } from "./rates.js";
import { type Rounding, roundRatio } from "./rounding.js";

/** ISO-4217 currency code. */
export type Currency = string;

/** The platform default currency. */
export const DEFAULT_CURRENCY: Currency = "LKR";

/** An exact amount: integer minor units plus a currency. Never a float. */
export interface Money {
  readonly minor: bigint;
  readonly currency: Currency;
}

/** True for a well-formed 3-letter ISO currency code. */
export function isCurrency(code: string): boolean {
  return /^[A-Z]{3}$/.test(code);
}

/**
 * Construct a {@link Money}. `minor` is an integer count of minor units; a
 * `number` must be a safe integer (it is the JSON-wire form), never a float.
 */
export function money(minor: bigint | number, currency: Currency = DEFAULT_CURRENCY): Money {
  if (!isCurrency(currency)) throw new RangeError(`invalid currency: ${currency}`);
  if (typeof minor === "number") {
    if (!Number.isSafeInteger(minor)) {
      throw new RangeError(`money minor units must be a safe integer, got ${minor}`);
    }
    return { minor: BigInt(minor), currency };
  }
  return { minor, currency };
}

/** Zero in the given currency. */
export function zero(currency: Currency = DEFAULT_CURRENCY): Money {
  return money(0n, currency);
}

/** The JSON-safe integer minor-unit value. Throws if it exceeds `Number.MAX_SAFE_INTEGER`. */
export function toMinor(m: Money): number {
  if (m.minor > BigInt(Number.MAX_SAFE_INTEGER) || m.minor < BigInt(Number.MIN_SAFE_INTEGER)) {
    throw new RangeError(`money out of safe-integer range: ${m.minor}`);
  }
  return Number(m.minor);
}

/** Build money from a wire integer. */
export function fromMinor(minor: number, currency: Currency = DEFAULT_CURRENCY): Money {
  return money(minor, currency);
}

function assertSameCurrency(a: Money, b: Money): void {
  if (a.currency !== b.currency) {
    throw new TypeError(`currency mismatch: ${a.currency} vs ${b.currency}`);
  }
}

export function add(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return { minor: a.minor + b.minor, currency: a.currency };
}

export function subtract(a: Money, b: Money): Money {
  assertSameCurrency(a, b);
  return { minor: a.minor - b.minor, currency: a.currency };
}

export function negate(a: Money): Money {
  return { minor: -a.minor, currency: a.currency };
}

/** Multiply by an integer factor (e.g. a quantity count). Exact. */
export function multiplyInt(a: Money, factor: bigint | number): Money {
  const f = typeof factor === "number" ? BigInt(assertSafeInt(factor)) : factor;
  return { minor: a.minor * f, currency: a.currency };
}

function assertSafeInt(n: number): number {
  if (!Number.isSafeInteger(n)) throw new RangeError(`not a safe integer: ${n}`);
  return n;
}

/** Sum a list; empty sums to zero in `currency`. */
export function sum(items: readonly Money[], currency: Currency = DEFAULT_CURRENCY): Money {
  return items.reduce((acc, m) => add(acc, m), zero(items[0]?.currency ?? currency));
}

/** `-1 | 0 | 1` comparing `a` to `b` (same currency). */
export function compare(a: Money, b: Money): -1 | 0 | 1 {
  assertSameCurrency(a, b);
  if (a.minor < b.minor) return -1;
  if (a.minor > b.minor) return 1;
  return 0;
}

export function equals(a: Money, b: Money): boolean {
  return a.currency === b.currency && a.minor === b.minor;
}

export function isZero(a: Money): boolean {
  return a.minor === 0n;
}

export function isNegative(a: Money): boolean {
  return a.minor < 0n;
}

export function max(a: Money, b: Money): Money {
  return compare(a, b) >= 0 ? a : b;
}

export function min(a: Money, b: Money): Money {
  return compare(a, b) <= 0 ? a : b;
}

/**
 * Multiply money by a rational `numerator/denominator` and round to whole minor
 * units with the given mode. Used for rate application (tax, discount %) via
 * {@link applyRatio}. Both parts are integers, so no float enters.
 */
export function mulRatio(
  a: Money,
  numerator: bigint,
  denominator: bigint,
  rounding: Rounding,
): Money {
  return { minor: roundRatio(a.minor * numerator, denominator, rounding), currency: a.currency };
}

/**
 * Apply a parts-per-million rate (e.g. 180000 = 18%) to money, rounding to whole
 * minor units. See {@link PPM}.
 */
export function applyPpm(a: Money, ppm: bigint | number, rounding: Rounding): Money {
  const p = typeof ppm === "number" ? BigInt(assertSafeInt(ppm)) : ppm;
  return mulRatio(a, p, PPM, rounding);
}

/**
 * Split `total` into `weights.length` parts proportional to `weights`, so the
 * parts **sum exactly to `total`** with no minor unit lost or created (largest
 * remainder / Hamilton method). Weights must be non-negative and not all zero.
 * A negative total allocates the remainder symmetrically. This is how an order
 * discount and shared tax are spread across lines without drift.
 */
export function allocate(total: Money, weights: readonly bigint[]): Money[] {
  if (weights.length === 0) return [];
  if (weights.some((w) => w < 0n)) throw new RangeError("allocate weights must be non-negative");
  const weightSum = weights.reduce((acc, w) => acc + w, 0n);
  if (weightSum === 0n) {
    // No basis to weight by: put everything on the first part.
    return weights.map((_, i) => (i === 0 ? total : zero(total.currency)));
  }
  const floors: bigint[] = [];
  const remainders: Array<{ index: number; rem: bigint }> = [];
  let allocated = 0n;
  for (const [i, w] of weights.entries()) {
    const exact = total.minor * w;
    // Floor toward negative infinity so remainders are always >= 0.
    const q = floorDiv(exact, weightSum);
    const r = exact - q * weightSum;
    floors.push(q);
    remainders.push({ index: i, rem: r });
    allocated += q;
  }
  let leftover = total.minor - allocated;
  // leftover is in [0, weights.length) minor units; hand them to the largest
  // remainders first (ties by lower index for determinism).
  remainders.sort((x, y) => (y.rem === x.rem ? x.index - y.index : y.rem > x.rem ? 1 : -1));
  for (const { index } of remainders) {
    if (leftover <= 0n) break;
    floors[index] = (floors[index] ?? 0n) + 1n;
    leftover -= 1n;
  }
  return floors.map((minor) => ({ minor, currency: total.currency }));
}

/** Integer division flooring toward negative infinity (bigint `/` truncates). */
export function floorDiv(a: bigint, b: bigint): bigint {
  const q = a / b;
  if (a % b !== 0n && a < 0n !== b < 0n) return q - 1n;
  return q;
}
