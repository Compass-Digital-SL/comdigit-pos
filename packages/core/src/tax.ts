/**
 * Tax (VAT) calculation (T14; regulatory VAT-2, VAT-3). Tax rates are ppm with
 * effective dates, grouped by tax class. A tenant prices either **tax-inclusive**
 * (the shelf price contains the tax) or **tax-exclusive** (tax is added). Tax is
 * computed **per line**, then summarised by rate for the invoice (VAT-8 feeds off
 * this). Exempt lines carry a zero rate and never produce tax.
 *
 * Rounding happens once per line at the documented point in the order (see
 * cart.ts): the line's taxable base is already rounded, so tax = round(base × rate).
 */

import { type Money, zero } from "./money.js";
import { PPM } from "./rates.js";
import { type Rounding, roundRatio } from "./rounding.js";

export type PricingMode = "inclusive" | "exclusive";

/** A tax rate for a class, effective over a date range. */
export interface TaxRate {
  readonly taxClassId: string;
  /** Rate in ppm (VAT 18% = 180000; exempt/zero-rated = 0). */
  readonly ppm: number;
  readonly effectiveFrom: number;
  readonly effectiveTo: number | null;
}

/** Resolve the rate (ppm) for a tax class at a time; `null` if none configured. */
export function resolveRate(
  rates: readonly TaxRate[],
  taxClassId: string,
  at: number,
): number | null {
  let best: TaxRate | null = null;
  for (const r of rates) {
    if (r.taxClassId !== taxClassId) continue;
    if (at < r.effectiveFrom) continue;
    if (r.effectiveTo !== null && at >= r.effectiveTo) continue;
    if (best === null || r.effectiveFrom > best.effectiveFrom) best = r;
  }
  return best?.ppm ?? null;
}

/** The net / tax / gross split of a taxed amount. */
export interface TaxSplit {
  readonly net: Money;
  readonly tax: Money;
  readonly gross: Money;
}

/**
 * Split an `amount` into net, tax and gross for the given rate and pricing mode.
 * In `exclusive` mode `amount` is the net and tax is added on top. In `inclusive`
 * mode `amount` is the gross and the tax is extracted from within it. A zero rate
 * yields `net = gross = amount`, tax 0 (exempt / zero-rated).
 */
export function splitTax(
  amount: Money,
  ppm: number,
  mode: PricingMode,
  rounding: Rounding,
): TaxSplit {
  if (ppm < 0 || !Number.isInteger(ppm)) throw new RangeError(`invalid tax ppm: ${ppm}`);
  const rate = BigInt(ppm);
  if (rate === 0n) {
    return { net: amount, tax: zero(amount.currency), gross: amount };
  }
  if (mode === "exclusive") {
    const taxMinor = roundRatio(amount.minor * rate, PPM, rounding);
    const tax: Money = { minor: taxMinor, currency: amount.currency };
    return {
      net: amount,
      tax,
      gross: { minor: amount.minor + taxMinor, currency: amount.currency },
    };
  }
  // inclusive: net = gross × 1e6 / (1e6 + rate); tax = gross − net.
  const netMinor = roundRatio(amount.minor * PPM, PPM + rate, rounding);
  const net: Money = { minor: netMinor, currency: amount.currency };
  return {
    net,
    tax: { minor: amount.minor - netMinor, currency: amount.currency },
    gross: amount,
  };
}

/** One row of the invoice tax summary (VAT-8): a rate and its totals. */
export interface TaxSummaryRow {
  readonly ppm: number;
  readonly net: Money;
  readonly tax: Money;
  readonly gross: Money;
}

/**
 * Summarise per-line tax splits by rate for the invoice. Rows are sorted by rate
 * ascending so the output is deterministic. Lines tagged with their rate ppm.
 */
export function summariseTax(
  lines: readonly { ppm: number; split: TaxSplit }[],
  currency: string,
): TaxSummaryRow[] {
  const byRate = new Map<number, { net: bigint; tax: bigint; gross: bigint }>();
  for (const { ppm, split } of lines) {
    const row = byRate.get(ppm) ?? { net: 0n, tax: 0n, gross: 0n };
    row.net += split.net.minor;
    row.tax += split.tax.minor;
    row.gross += split.gross.minor;
    byRate.set(ppm, row);
  }
  return [...byRate.entries()]
    .sort((a, b) => a[0] - b[0])
    .map(([ppm, r]) => ({
      ppm,
      net: { minor: r.net, currency },
      tax: { minor: r.tax, currency },
      gross: { minor: r.gross, currency },
    }));
}
