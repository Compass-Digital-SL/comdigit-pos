/**
 * Loyalty **earn** calculation (T14). Points are earned on spend, with optional
 * per-category multipliers and category/product exclusions. The programme
 * configuration (what earns, at what rate) is authored in T32; this module is
 * only the calculation, so the POS and the server award identical points.
 *
 * Points are whole integers: a fractional point is floored (a shopper never earns
 * a part-point). All maths is exact bigint.
 */

import { floorDiv, type Money } from "./money.js";
import { PPM } from "./rates.js";

/** A line considered for earning: its spend basis and classification. */
export interface EarnLine {
  readonly amount: Money;
  readonly categoryId?: string | null;
  readonly productId?: string | null;
}

/** The earn rules. Rates and multipliers are ppm (1_000_000 = 1×). */
export interface LoyaltyProgramme {
  /** Points earned per minor unit of spend, in ppm (10000 ppm = 0.01 point/minor = 1%). */
  readonly baseRatePpm: number;
  /** Per-category multiplier in ppm (1_000_000 = 1×). Missing = 1×. */
  readonly categoryMultipliersPpm?: Readonly<Record<string, number>>;
  /** Categories that earn nothing. */
  readonly excludedCategoryIds?: readonly string[];
  /** Products that earn nothing. */
  readonly excludedProductIds?: readonly string[];
}

/** Points earned by one line (floored), and whether it was excluded. */
export interface EarnLineResult {
  readonly points: bigint;
  readonly excluded: boolean;
}

function isExcluded(line: EarnLine, programme: LoyaltyProgramme): boolean {
  if (line.categoryId && programme.excludedCategoryIds?.includes(line.categoryId)) return true;
  if (line.productId && programme.excludedProductIds?.includes(line.productId)) return true;
  return false;
}

/** Points for one line: `floor(amount × baseRate × categoryMultiplier)`. */
export function earnForLine(line: EarnLine, programme: LoyaltyProgramme): EarnLineResult {
  if (programme.baseRatePpm < 0 || !Number.isInteger(programme.baseRatePpm)) {
    throw new RangeError(`invalid baseRatePpm: ${programme.baseRatePpm}`);
  }
  if (isExcluded(line, programme) || line.amount.minor <= 0n) {
    return { points: 0n, excluded: isExcluded(line, programme) };
  }
  const multiplierPpm = BigInt(
    (line.categoryId && programme.categoryMultipliersPpm?.[line.categoryId]) || Number(PPM),
  );
  // points = amount.minor × baseRatePpm/1e6 × multiplierPpm/1e6, floored.
  const numerator = line.amount.minor * BigInt(programme.baseRatePpm) * multiplierPpm;
  const points = floorDiv(numerator, PPM * PPM);
  return { points, excluded: false };
}

/** Total points earned across the cart's lines. */
export function earnPoints(lines: readonly EarnLine[], programme: LoyaltyProgramme): bigint {
  return lines.reduce((acc, line) => acc + earnForLine(line, programme).points, 0n);
}
