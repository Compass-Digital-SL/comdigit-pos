import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  buildVarianceReport,
  countVarianceMilli,
  hasVariance,
  mergeCounterTallies,
} from "./stock-count.js";

describe("countVarianceMilli", () => {
  it("is counted minus snapshot (signed)", () => {
    expect(countVarianceMilli(8_000n, 10_000n)).toBe(-2_000n); // shrinkage
    expect(countVarianceMilli(12_000n, 10_000n)).toBe(2_000n); // overage
    expect(countVarianceMilli(10_000n, 10_000n)).toBe(0n);
  });
  it("hasVariance flags a non-zero difference", () => {
    expect(hasVariance(10_000n, 10_000n)).toBe(false);
    expect(hasVariance(9_000n, 10_000n)).toBe(true);
  });
});

describe("mergeCounterTallies", () => {
  it("sums counter tallies", () => {
    expect(mergeCounterTallies([1_000n, 2_000n, 3_000n])).toBe(6_000n);
    expect(mergeCounterTallies([])).toBe(0n);
  });
  it("is order-independent (property)", () => {
    fc.assert(
      fc.property(fc.array(fc.bigInt({ min: 0n, max: 1_000_000n }), { maxLength: 30 }), (xs) => {
        const reversed = [...xs].reverse();
        expect(mergeCounterTallies(reversed)).toBe(mergeCounterTallies(xs));
      }),
    );
  });
});

describe("buildVarianceReport", () => {
  it("computes per-line variance and carries batch", () => {
    const report = buildVarianceReport([
      { variantId: "v1", locationId: "l1", snapshotMilli: 10_000n, countedMilli: 8_000n },
      {
        variantId: "v2",
        locationId: "l1",
        batchId: "b1",
        snapshotMilli: 5_000n,
        countedMilli: 5_000n,
      },
    ]);
    expect(report[0]).toMatchObject({ variantId: "v1", batchId: null, varianceMilli: -2_000n });
    expect(report[1]).toMatchObject({ variantId: "v2", batchId: "b1", varianceMilli: 0n });
  });

  // Sales-during-count: applying the snapshot variance on top of a level reduced by
  // post-freeze sales lands at counted − sales (acceptance).
  it("snapshot variance preserves post-freeze sales (property)", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 1_000_000n }), // snapshot S
        fc.bigInt({ min: 0n, max: 1_000_000n }), // counted C
        fc.bigInt({ min: 0n, max: 1_000_000n }), // sales D after freeze
        (snapshot, counted, sales) => {
          const currentLevel = snapshot - sales; // level after post-freeze sales
          const variance = countVarianceMilli(counted, snapshot);
          const applied = currentLevel + variance;
          expect(applied).toBe(counted - sales);
        },
      ),
    );
  });
});
