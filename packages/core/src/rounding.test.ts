import { describe, expect, it } from "vitest";
import { cashRoundingAdjustment, roundCash, roundRatio } from "./rounding.js";

describe("roundRatio", () => {
  it("rounds half-up (away from zero)", () => {
    expect(roundRatio(5n, 2n, "half-up")).toBe(3n); // 2.5 -> 3
    expect(roundRatio(7n, 2n, "half-up")).toBe(4n); // 3.5 -> 4
    expect(roundRatio(-5n, 2n, "half-up")).toBe(-3n); // -2.5 -> -3
  });

  it("rounds half-even (banker's)", () => {
    expect(roundRatio(5n, 2n, "half-even")).toBe(2n); // 2.5 -> 2
    expect(roundRatio(7n, 2n, "half-even")).toBe(4n); // 3.5 -> 4
    expect(roundRatio(-5n, 2n, "half-even")).toBe(-2n); // -2.5 -> -2
  });

  it("rounds below and above the half", () => {
    expect(roundRatio(4n, 3n, "half-up")).toBe(1n); // 1.33 -> 1
    expect(roundRatio(5n, 3n, "half-up")).toBe(2n); // 1.66 -> 2
    expect(roundRatio(-5n, 3n, "half-even")).toBe(-2n);
  });

  it("is exact when divisible", () => {
    expect(roundRatio(6n, 3n, "half-up")).toBe(2n);
    expect(roundRatio(-6n, 3n, "half-up")).toBe(-2n);
  });

  it("rejects a non-positive denominator", () => {
    expect(() => roundRatio(1n, 0n, "half-up")).toThrow(RangeError);
    expect(() => roundRatio(1n, -2n, "half-up")).toThrow(RangeError);
  });
});

describe("cash rounding", () => {
  it("is a no-op at step 1", () => {
    expect(roundCash(12345n, 1)).toBe(12345n);
    expect(cashRoundingAdjustment(12345n, 1)).toBe(0n);
  });

  it("rounds to the nearest rupee (100 minor)", () => {
    expect(roundCash(12345n, 100)).toBe(12300n); // .45 -> down
    expect(roundCash(12355n, 100)).toBe(12400n); // .55 -> up
    expect(roundCash(12350n, 100)).toBe(12400n); // half up
    expect(cashRoundingAdjustment(12345n, 100)).toBe(-45n);
  });

  it("rounds to the nearest 5 and 10 rupees", () => {
    expect(roundCash(12345n, 500)).toBe(12500n);
    expect(roundCash(12345n, 1000)).toBe(12000n);
  });
});
