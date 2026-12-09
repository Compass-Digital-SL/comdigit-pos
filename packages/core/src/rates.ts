/**
 * Rates as integers (ADR-0008, T14). A rate is **parts per million** (ppm): the
 * fraction `ppm / 1_000_000`. VAT 18% is `180_000`; 100% is `1_000_000`. Integers
 * keep rate maths exact and float-free. Discount ceilings in `@comdigit/modules`
 * use the same unit.
 */

/** 100% in parts-per-million. */
export const PPM = 1_000_000n;

/** 100% as a number, for percentage ↔ ppm helpers. */
export const PPM_NUMBER = 1_000_000;

/** A rate in parts-per-million (integer). */
export type Ppm = number;

/** Convert a percentage (e.g. 18, 2.5) to ppm. Rounds to the nearest ppm. */
export function percentToPpm(percent: number): Ppm {
  if (!Number.isFinite(percent)) throw new RangeError(`percent not finite: ${percent}`);
  return Math.round(percent * 10_000);
}

/** Convert ppm to a percentage number (display only, never for money maths). */
export function ppmToPercent(ppm: Ppm): number {
  return ppm / 10_000;
}

/** True for a valid, non-negative, finite ppm integer. */
export function isValidPpm(ppm: number): boolean {
  return Number.isInteger(ppm) && ppm >= 0;
}
