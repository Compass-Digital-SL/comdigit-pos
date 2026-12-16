import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  add,
  allocate,
  applyPpm,
  compare,
  DEFAULT_CURRENCY,
  equals,
  floorDiv,
  fromMinor,
  isCurrency,
  isNegative,
  isZero,
  max,
  min,
  money,
  mulRatio,
  multiplyInt,
  negate,
  subtract,
  sum,
  toMinor,
  zero,
} from "./money.js";

describe("money construction", () => {
  it("builds from bigint and number", () => {
    expect(money(150n).minor).toBe(150n);
    expect(money(150).minor).toBe(150n);
    expect(money(0n).currency).toBe("LKR");
    expect(zero("USD").currency).toBe("USD");
  });

  it("rejects an invalid currency", () => {
    expect(() => money(1n, "lkr")).toThrow(RangeError);
    expect(() => money(1n, "LK")).toThrow(RangeError);
    expect(isCurrency("LKR")).toBe(true);
    expect(isCurrency("US")).toBe(false);
  });

  it("rejects a non-safe-integer number", () => {
    expect(() => money(1.5)).toThrow(RangeError);
    expect(() => money(Number.MAX_SAFE_INTEGER + 2)).toThrow(RangeError);
  });

  it("round-trips through the wire integer", () => {
    expect(toMinor(fromMinor(12345))).toBe(12345);
    expect(DEFAULT_CURRENCY).toBe("LKR");
  });

  it("throws converting an out-of-safe-range amount to a number", () => {
    const big = money(BigInt(Number.MAX_SAFE_INTEGER) + 10n);
    expect(() => toMinor(big)).toThrow(RangeError);
    const small = money(BigInt(Number.MIN_SAFE_INTEGER) - 10n);
    expect(() => toMinor(small)).toThrow(RangeError);
  });
});

describe("money arithmetic", () => {
  it("adds, subtracts, negates", () => {
    expect(add(money(100n), money(50n)).minor).toBe(150n);
    expect(subtract(money(100n), money(50n)).minor).toBe(50n);
    expect(negate(money(100n)).minor).toBe(-100n);
  });

  it("rejects currency mismatch", () => {
    expect(() => add(money(1n, "LKR"), money(1n, "USD"))).toThrow(TypeError);
    expect(() => compare(money(1n, "LKR"), money(1n, "USD"))).toThrow(TypeError);
  });

  it("multiplies by an integer", () => {
    expect(multiplyInt(money(100n), 3).minor).toBe(300n);
    expect(multiplyInt(money(100n), 3n).minor).toBe(300n);
    expect(() => multiplyInt(money(100n), 1.5)).toThrow(RangeError);
  });

  it("sums, with empty summing to zero", () => {
    expect(sum([money(10n), money(20n), money(30n)]).minor).toBe(60n);
    expect(sum([], "USD").minor).toBe(0n);
    expect(sum([]).currency).toBe("LKR");
  });

  it("compares and tests", () => {
    expect(compare(money(1n), money(2n))).toBe(-1);
    expect(compare(money(2n), money(1n))).toBe(1);
    expect(compare(money(1n), money(1n))).toBe(0);
    expect(equals(money(1n), money(1n))).toBe(true);
    expect(equals(money(1n, "LKR"), money(1n, "USD"))).toBe(false);
    expect(isZero(zero())).toBe(true);
    expect(isNegative(money(-1n))).toBe(true);
    expect(max(money(1n), money(2n)).minor).toBe(2n);
    expect(min(money(1n), money(2n)).minor).toBe(1n);
  });
});

describe("mulRatio / applyPpm", () => {
  it("applies a ppm rate with rounding", () => {
    // 18% of 100 = 18
    expect(applyPpm(money(100n), 180000, "half-up").minor).toBe(18n);
    // 18% of 999 = 179.82 -> 180 half-up
    expect(applyPpm(money(999n), 180000, "half-up").minor).toBe(180n);
    expect(applyPpm(money(999n), 180000n, "half-even").minor).toBe(180n);
  });

  it("mulRatio divides exactly with rounding", () => {
    expect(mulRatio(money(10n), 1n, 3n, "half-up").minor).toBe(3n);
  });
});

describe("allocate", () => {
  it("splits with no cent lost", () => {
    const parts = allocate(money(100n), [1n, 1n, 1n]);
    expect(parts.map((p) => p.minor)).toEqual([34n, 33n, 33n]);
    expect(sum(parts).minor).toBe(100n);
  });

  it("weights proportionally", () => {
    const parts = allocate(money(100n), [3n, 1n]);
    expect(parts.map((p) => p.minor)).toEqual([75n, 25n]);
  });

  it("handles all-zero weights by loading the first part", () => {
    const parts = allocate(money(100n), [0n, 0n, 0n]);
    expect(parts.map((p) => p.minor)).toEqual([100n, 0n, 0n]);
  });

  it("returns empty for no weights", () => {
    expect(allocate(money(100n), [])).toEqual([]);
  });

  it("rejects negative weights", () => {
    expect(() => allocate(money(100n), [-1n, 2n])).toThrow(RangeError);
  });

  it("allocates a negative total losslessly", () => {
    const parts = allocate(money(-100n), [1n, 1n, 1n]);
    expect(sum(parts).minor).toBe(-100n);
  });

  it("property: parts always sum to the total", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: -1_000_000, max: 1_000_000 }),
        fc.array(fc.bigInt({ min: 0n, max: 1000n }), { minLength: 1, maxLength: 12 }),
        (totalMinor, weights) => {
          const parts = allocate(money(totalMinor), weights);
          expect(sum(parts).minor).toBe(BigInt(totalMinor));
        },
      ),
    );
  });
});

describe("floorDiv", () => {
  it("floors toward negative infinity", () => {
    expect(floorDiv(7n, 2n)).toBe(3n);
    expect(floorDiv(-7n, 2n)).toBe(-4n);
    expect(floorDiv(7n, -2n)).toBe(-4n);
    expect(floorDiv(-6n, 2n)).toBe(-3n);
    expect(floorDiv(6n, 3n)).toBe(2n);
  });
});
