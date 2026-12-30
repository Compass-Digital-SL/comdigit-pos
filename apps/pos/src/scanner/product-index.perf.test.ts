/**
 * Scan-replay performance benchmark (T22; performance-budgets.md).
 *
 * Builds the realistic data set — 100k SKUs / 300k barcodes — and replays scans
 * and type-ahead searches, asserting the budgets:
 *   - scan → line added + totals updated ≤ 50 ms p95
 *   - product search (type → results)   ≤ 30 ms p95
 *
 * The gate runs on the CI runner, which is faster than the reference PC (a
 * Celeron N4020/J4125, 4 GB); a green gate here is necessary but not sufficient —
 * the reference-PC figure, recorded in the PR, is the one of record (as for the
 * T21b cold-start bench). The numbers are logged so they can be pasted into the PR.
 */

import { describe, expect, it } from "vitest";
import {
  addLine,
  computeTotals,
  emptyDraft,
  lineFromMatch,
  type SellPricingContext,
} from "../sell/index.js";
import { makeCatalogue, p95 } from "./fixture.js";
import { ProductIndex } from "./product-index.js";

const VARIANTS = 100_000;
const BARCODES_PER = 3; // → 300k barcodes

const CTX: SellPricingContext = {
  pricingMode: "exclusive",
  taxRates: [{ taxClassId: "standard", ppm: 180000, effectiveFrom: 0, effectiveTo: null }],
  at: Date.now(),
  rounding: "half-up",
};

describe("ProductIndex performance (100k SKUs / 300k barcodes)", () => {
  it("meets the scan→line and search p95 budgets", () => {
    const buildStart = performance.now();
    const { variants, scanSample, searchSample } = makeCatalogue({
      variantCount: VARIANTS,
      barcodesPerVariant: BARCODES_PER,
    });
    const index = new ProductIndex();
    index.load(variants);
    const buildMs = performance.now() - buildStart;

    expect(index.size).toBe(VARIANTS);
    expect(index.barcodeCount).toBe(VARIANTS * BARCODES_PER);

    // Warm up (JIT, caches) without recording.
    for (let i = 0; i < 50; i++) {
      const code = scanSample[i % scanSample.length] as string;
      const m = index.lookupBarcode(code);
      if (m)
        computeTotals(addLine(emptyDraft(), lineFromMatch("w", m.variant, m.unit, 1000n)), CTX);
      index.search(searchSample[i % searchSample.length] as string, 20);
    }

    // Scan → line + totals.
    const scanTimes: number[] = [];
    for (const code of scanSample) {
      const t0 = performance.now();
      const match = index.lookupBarcode(code);
      if (match) {
        const draft = addLine(emptyDraft(), lineFromMatch("L", match.variant, match.unit, 1000n));
        computeTotals(draft, CTX);
      }
      scanTimes.push(performance.now() - t0);
    }

    // Type-ahead search.
    const searchTimes: number[] = [];
    for (const query of searchSample) {
      const t0 = performance.now();
      index.search(query, 20);
      searchTimes.push(performance.now() - t0);
    }

    const scanP95 = p95(scanTimes);
    const searchP95 = p95(searchTimes);
    console.log(
      `[T22 bench] build=${buildMs.toFixed(0)}ms scan_p95=${scanP95.toFixed(3)}ms search_p95=${searchP95.toFixed(3)}ms (n=${scanSample.length})`,
    );

    expect(scanP95).toBeLessThanOrEqual(50);
    expect(searchP95).toBeLessThanOrEqual(30);
  }, 120_000);
});
