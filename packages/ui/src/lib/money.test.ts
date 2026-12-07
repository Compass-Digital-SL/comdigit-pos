import { describe, expect, it } from "vitest";
import { formatMinorUnits, normalizeQuantity, parseToMinorUnits } from "./money.js";

describe("formatMinorUnits", () => {
  it("formats minor units into a major-unit string", () => {
    expect(formatMinorUnits(1250)).toBe("12.50");
    expect(formatMinorUnits(5)).toBe("0.05");
    expect(formatMinorUnits(0)).toBe("0.00");
    expect(formatMinorUnits(-1299)).toBe("-12.99");
    expect(formatMinorUnits(1234, 0)).toBe("1234");
    expect(formatMinorUnits(1234567, 3)).toBe("1234.567");
  });

  it("rejects non-integer minor units", () => {
    expect(() => formatMinorUnits(1.5)).toThrow(RangeError);
  });
});

describe("parseToMinorUnits", () => {
  it("parses well-formed decimals without floating point", () => {
    expect(parseToMinorUnits("12.50")).toBe(1250);
    expect(parseToMinorUnits("12.5")).toBe(1250);
    expect(parseToMinorUnits("0.05")).toBe(5);
    expect(parseToMinorUnits(".5")).toBe(50);
    expect(parseToMinorUnits("100")).toBe(10000);
    expect(parseToMinorUnits("-3.20")).toBe(-320);
    expect(parseToMinorUnits("1,234.00")).toBe(123400);
    expect(parseToMinorUnits("1234", 0)).toBe(1234);
  });

  it("round-trips with formatMinorUnits", () => {
    for (const minor of [0, 1, 99, 100, 1250, 9999999, -4201]) {
      expect(parseToMinorUnits(formatMinorUnits(minor))).toBe(minor);
    }
  });

  it("returns null for malformed or over-precise input", () => {
    expect(parseToMinorUnits("")).toBeNull();
    expect(parseToMinorUnits("abc")).toBeNull();
    expect(parseToMinorUnits("-")).toBeNull();
    expect(parseToMinorUnits("12.345")).toBeNull(); // 3 dp > 2
    expect(parseToMinorUnits("1.2.3")).toBeNull();
  });
});

describe("normalizeQuantity", () => {
  it("normalises to a canonical fixed-point string (numeric(14,3))", () => {
    expect(normalizeQuantity("2.500")).toBe("2.5");
    expect(normalizeQuantity("2.000")).toBe("2");
    expect(normalizeQuantity("007")).toBe("7");
    expect(normalizeQuantity("0.125")).toBe("0.125");
    expect(normalizeQuantity(".5")).toBe("0.5");
  });

  it("rejects more than three decimals and malformed values", () => {
    expect(normalizeQuantity("1.2345")).toBeNull();
    expect(normalizeQuantity("")).toBeNull();
    expect(normalizeQuantity("-1")).toBeNull(); // quantities are non-negative here
    expect(normalizeQuantity("abc")).toBeNull();
  });
});
