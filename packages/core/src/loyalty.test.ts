import { describe, expect, it } from "vitest";
import { earnForLine, earnPoints, type LoyaltyProgramme } from "./loyalty.js";
import { money } from "./money.js";

// 1 point per 100 minor units spent = 10000 ppm (0.01 point per minor).
const programme: LoyaltyProgramme = {
  baseRatePpm: 10_000,
  categoryMultipliersPpm: { electronics: 2_000_000 },
  excludedCategoryIds: ["gift-card"],
  excludedProductIds: ["p-excluded"],
};

describe("earnForLine", () => {
  it("earns floored points at the base rate", () => {
    // 10000 minor * 0.01 = 100 points
    expect(earnForLine({ amount: money(10_000n) }, programme).points).toBe(100n);
    // 150 minor * 0.01 = 1.5 -> floor 1
    expect(earnForLine({ amount: money(150n) }, programme).points).toBe(1n);
  });

  it("applies a category multiplier", () => {
    // electronics 2x: 10000 * 0.01 * 2 = 200
    expect(
      earnForLine({ amount: money(10_000n), categoryId: "electronics" }, programme).points,
    ).toBe(200n);
  });

  it("earns nothing for an excluded category or product", () => {
    const cat = earnForLine({ amount: money(10_000n), categoryId: "gift-card" }, programme);
    expect(cat.points).toBe(0n);
    expect(cat.excluded).toBe(true);
    expect(earnForLine({ amount: money(10_000n), productId: "p-excluded" }, programme).points).toBe(
      0n,
    );
  });

  it("earns nothing for a non-positive amount", () => {
    expect(earnForLine({ amount: money(0n) }, programme).points).toBe(0n);
    expect(earnForLine({ amount: money(-500n) }, programme).points).toBe(0n);
  });

  it("rejects an invalid base rate", () => {
    expect(() => earnForLine({ amount: money(1n) }, { baseRatePpm: -1 })).toThrow(RangeError);
  });
});

describe("earnPoints", () => {
  it("sums points across lines", () => {
    const points = earnPoints(
      [
        { amount: money(10_000n) },
        { amount: money(10_000n), categoryId: "electronics" },
        { amount: money(10_000n), categoryId: "gift-card" },
      ],
      programme,
    );
    expect(points).toBe(300n); // 100 + 200 + 0
  });
});
