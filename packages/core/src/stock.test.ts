import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { isLowStock, sumQtyMilli, weightedAverageCost, wouldOversell } from "./stock.js";

describe("sumQtyMilli", () => {
  it("sums signed movements", () => {
    expect(sumQtyMilli([{ qtyMilli: 1000 }, { qtyMilli: -300 }, { qtyMilli: 500 }])).toBe(1200);
  });

  it("is empty-safe", () => {
    expect(sumQtyMilli([])).toBe(0);
  });

  it("property: the level always equals the ledger sum regardless of order", () => {
    fc.assert(
      fc.property(fc.array(fc.integer({ min: -1_000_000, max: 1_000_000 })), (qtys) => {
        const movements = qtys.map((qtyMilli) => ({ qtyMilli }));
        const forward = sumQtyMilli(movements);
        const reversed = sumQtyMilli([...movements].reverse());
        const direct = qtys.reduce((a, b) => a + b, 0);
        return forward === direct && reversed === direct;
      }),
    );
  });
});

describe("weightedAverageCost", () => {
  it("first receipt into an empty level yields the receipt cost", () => {
    expect(weightedAverageCost(0, 0n, 10_000, 500n)).toBe(500n);
  });

  it("matches hand-calculated fixtures", () => {
    // 10 units @ 100, then 10 units @ 200 → average 150.
    expect(weightedAverageCost(10_000, 100n, 10_000, 200n)).toBe(150n);
    // 5 units @ 100, then 15 units @ 300 → (500 + 4500) / 20 = 250.
    expect(weightedAverageCost(5_000, 100n, 15_000, 300n)).toBe(250n);
    // 3 units @ 100, then 1 unit @ 150 → (300 + 150) / 4 = 112.5 → 113 (half-up).
    expect(weightedAverageCost(3_000, 100n, 1_000, 150n)).toBe(113n);
  });

  it("leaves the average unchanged for a zero or non-positive receipt", () => {
    expect(weightedAverageCost(10_000, 150n, 0, 999n)).toBe(150n);
    expect(weightedAverageCost(10_000, 150n, -5_000, 999n)).toBe(150n);
  });

  it("leaves the average unchanged when total on-hand would stay ≤ 0", () => {
    expect(weightedAverageCost(-20_000, 150n, 10_000, 999n)).toBe(150n);
  });

  it("rejects a negative receipt cost", () => {
    expect(() => weightedAverageCost(1_000, 0n, 1_000, -1n)).toThrow();
  });

  it("property: the average stays within the min/max of the two unit costs", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1, max: 10_000_000 }),
        fc.bigInt({ min: 0n, max: 100_000_000n }),
        fc.integer({ min: 1, max: 10_000_000 }),
        fc.bigInt({ min: 0n, max: 100_000_000n }),
        (prevQ, prevAvg, recvQ, recvCost) => {
          const avg = weightedAverageCost(prevQ, prevAvg, recvQ, recvCost);
          const lo = prevAvg < recvCost ? prevAvg : recvCost;
          const hi = prevAvg > recvCost ? prevAvg : recvCost;
          return avg >= lo && avg <= hi;
        },
      ),
    );
  });
});

describe("isLowStock", () => {
  it("is false when no reorder point is set", () => {
    expect(isLowStock(5_000, null)).toBe(false);
    expect(isLowStock(5_000, undefined)).toBe(false);
  });

  it("is true at or below the reorder point", () => {
    expect(isLowStock(5_000, 5_000)).toBe(true);
    expect(isLowStock(4_999, 5_000)).toBe(true);
    expect(isLowStock(5_001, 5_000)).toBe(false);
  });
});

describe("wouldOversell", () => {
  it("detects going below zero", () => {
    expect(wouldOversell(3_000, 5_000)).toBe(true);
    expect(wouldOversell(5_000, 5_000)).toBe(false);
    expect(wouldOversell(5_000, 3_000)).toBe(false);
  });
});
