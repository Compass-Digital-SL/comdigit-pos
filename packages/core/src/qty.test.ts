import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { money } from "./money.js";
import {
  formatQty,
  isPositive,
  isWhole,
  multiplyMoney,
  parseQty,
  QTY_SCALE,
  qtyMilli,
  qtyUnits,
} from "./qty.js";

describe("qty construction", () => {
  it("builds from milli and units", () => {
    expect(qtyMilli(1500n).milli).toBe(1500n);
    expect(qtyMilli(1500).milli).toBe(1500n);
    expect(qtyUnits(3).milli).toBe(3000n);
    expect(qtyUnits(3n).milli).toBe(3000n);
    expect(QTY_SCALE).toBe(1000n);
  });

  it("rejects a non-safe-integer milli", () => {
    expect(() => qtyMilli(1.5)).toThrow(RangeError);
  });
});

describe("parse/format", () => {
  it("parses decimals up to three places", () => {
    expect(parseQty("1.5").milli).toBe(1500n);
    expect(parseQty("0.250").milli).toBe(250n);
    expect(parseQty("3").milli).toBe(3000n);
    expect(parseQty("-2.125").milli).toBe(-2125n);
  });

  it("rejects malformed or too-precise input", () => {
    expect(() => parseQty("1.2345")).toThrow(RangeError);
    expect(() => parseQty("abc")).toThrow(RangeError);
    expect(() => parseQty("")).toThrow(RangeError);
  });

  it("formats with three decimals", () => {
    expect(formatQty(qtyMilli(1500n))).toBe("1.500");
    expect(formatQty(qtyMilli(250n))).toBe("0.250");
    expect(formatQty(qtyMilli(-2125n))).toBe("-2.125");
    expect(formatQty(qtyUnits(3))).toBe("3.000");
  });

  it("property: parse ∘ format is identity", () => {
    fc.assert(
      fc.property(fc.bigInt({ min: -10_000_000n, max: 10_000_000n }), (milli) => {
        const q = qtyMilli(milli);
        expect(parseQty(formatQty(q)).milli).toBe(milli);
      }),
    );
  });

  it("tests whole and positive", () => {
    expect(isWhole(qtyUnits(2))).toBe(true);
    expect(isWhole(qtyMilli(2500n))).toBe(false);
    expect(isPositive(qtyMilli(1n))).toBe(true);
    expect(isPositive(qtyMilli(-1n))).toBe(false);
  });
});

describe("multiplyMoney", () => {
  it("multiplies a unit price by a quantity", () => {
    expect(multiplyMoney(money(100n), qtyUnits(3), "half-up").minor).toBe(300n);
    // 100 x 1.5 = 150
    expect(multiplyMoney(money(100n), qtyMilli(1500n), "half-up").minor).toBe(150n);
    // 33 x 0.5 = 16.5 -> 17 half-up
    expect(multiplyMoney(money(33n), qtyMilli(500n), "half-up").minor).toBe(17n);
    // 33 x 0.5 = 16.5 -> 16 half-even
    expect(multiplyMoney(money(33n), qtyMilli(500n), "half-even").minor).toBe(16n);
  });
});
