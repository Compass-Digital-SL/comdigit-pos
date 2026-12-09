/**
 * Rounding rules, defined once (ADR-0008, T14). Two concerns:
 *
 * - **Minor-unit rounding** when a ratio (a rate, a share) produces a fraction of
 *   a minor unit: `half-up` (round half away from zero) or `half-even` (banker's).
 * - **Cash rounding**: the grand total of a cash tender is rounded to the nearest
 *   configured step (1 / 5 / 10 LKR, i.e. 100 / 500 / 1000 minor units) because the
 *   smallest coin in circulation may be larger than one minor unit. Card/other
 *   tenders are not cash-rounded.
 *
 * All arithmetic is exact integer/bigint; no float ever touches money.
 */

export type Rounding = "half-up" | "half-even";

/**
 * Divide `numerator / denominator` (both integers, `denominator > 0`) and round
 * to a whole number with the given mode. Exact — operates on bigint only.
 */
export function roundRatio(numerator: bigint, denominator: bigint, mode: Rounding): bigint {
  if (denominator <= 0n) throw new RangeError("denominator must be positive");
  const negative = numerator < 0n;
  const abs = negative ? -numerator : numerator;
  const q = abs / denominator;
  const r = abs % denominator;
  if (r === 0n) return negative ? -q : q;
  const twice = r * 2n;
  let rounded: bigint;
  if (twice < denominator) {
    rounded = q;
  } else if (twice > denominator) {
    rounded = q + 1n;
  } else {
    // Exactly half.
    rounded = mode === "half-up" ? q + 1n : q % 2n === 0n ? q : q + 1n;
  }
  return negative ? -rounded : rounded;
}

/** Cash-rounding step in minor units. `none` keeps the exact figure. */
export type CashRoundingStep = 1 | 100 | 500 | 1000;

/**
 * Round a grand total (minor units) to the nearest cash step, half away from
 * zero. `step` of 1 is a no-op (no cash rounding). Returns the rounded amount;
 * the rounding adjustment is `rounded - amount`.
 */
export function roundCash(amountMinor: bigint, step: CashRoundingStep): bigint {
  if (step === 1) return amountMinor;
  const s = BigInt(step);
  return roundRatio(amountMinor, s, "half-up") * s;
}

/** The adjustment cash rounding applies: `roundCash(amount, step) - amount`. */
export function cashRoundingAdjustment(amountMinor: bigint, step: CashRoundingStep): bigint {
  return roundCash(amountMinor, step) - amountMinor;
}
