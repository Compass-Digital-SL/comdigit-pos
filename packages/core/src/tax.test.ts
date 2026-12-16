import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { money } from "./money.js";
import { resolveRate, splitTax, summariseTax, type TaxRate } from "./tax.js";

const vat18: TaxRate = {
  taxClassId: "standard",
  ppm: 180_000,
  effectiveFrom: 0,
  effectiveTo: null,
};

describe("resolveRate", () => {
  it("finds the rate effective at a time", () => {
    const rates: TaxRate[] = [
      { taxClassId: "standard", ppm: 150_000, effectiveFrom: 0, effectiveTo: 100 },
      { taxClassId: "standard", ppm: 180_000, effectiveFrom: 100, effectiveTo: null },
    ];
    expect(resolveRate(rates, "standard", 50)).toBe(150_000);
    expect(resolveRate(rates, "standard", 150)).toBe(180_000);
  });

  it("returns null for an unknown class", () => {
    expect(resolveRate([vat18], "exempt", 10)).toBeNull();
  });
});

describe("splitTax exclusive", () => {
  it("adds tax on top", () => {
    const s = splitTax(money(10000n), 180_000, "exclusive", "half-up");
    expect(s.net.minor).toBe(10000n);
    expect(s.tax.minor).toBe(1800n);
    expect(s.gross.minor).toBe(11800n);
  });

  it("rounds the tax", () => {
    // 18% of 999 = 179.82 -> 180
    const s = splitTax(money(999n), 180_000, "exclusive", "half-up");
    expect(s.tax.minor).toBe(180n);
    expect(s.gross.minor).toBe(1179n);
  });
});

describe("splitTax inclusive", () => {
  it("extracts tax from within the gross", () => {
    // gross 11800 at 18% -> net 10000, tax 1800
    const s = splitTax(money(11800n), 180_000, "inclusive", "half-up");
    expect(s.net.minor).toBe(10000n);
    expect(s.tax.minor).toBe(1800n);
    expect(s.gross.minor).toBe(11800n);
  });
});

describe("splitTax exempt", () => {
  it("produces no tax for a zero rate", () => {
    const ex = splitTax(money(500n), 0, "exclusive", "half-up");
    expect(ex.net.minor).toBe(500n);
    expect(ex.tax.minor).toBe(0n);
    expect(ex.gross.minor).toBe(500n);
    const inc = splitTax(money(500n), 0, "inclusive", "half-up");
    expect(inc.gross.minor).toBe(500n);
    expect(inc.tax.minor).toBe(0n);
  });

  it("rejects a negative or fractional rate", () => {
    expect(() => splitTax(money(1n), -1, "exclusive", "half-up")).toThrow(RangeError);
    expect(() => splitTax(money(1n), 1.5, "exclusive", "half-up")).toThrow(RangeError);
  });
});

describe("summariseTax", () => {
  it("groups by rate and sorts ascending", () => {
    const lines = [
      { ppm: 180_000, split: splitTax(money(10000n), 180_000, "exclusive", "half-up") },
      { ppm: 0, split: splitTax(money(500n), 0, "exclusive", "half-up") },
      { ppm: 180_000, split: splitTax(money(2000n), 180_000, "exclusive", "half-up") },
    ];
    const rows = summariseTax(lines, "LKR");
    expect(rows.map((r) => r.ppm)).toEqual([0, 180_000]);
    const standard = rows[1];
    expect(standard?.net.minor).toBe(12000n);
    expect(standard?.tax.minor).toBe(2160n);
    expect(standard?.gross.minor).toBe(14160n);
  });
});

describe("inclusive <-> exclusive round-trip (property)", () => {
  it("net then +tax reconstructs within rounding", () => {
    fc.assert(
      fc.property(fc.integer({ min: 1, max: 10_000_000 }), (grossMinor) => {
        const inc = splitTax(money(grossMinor), 180_000, "inclusive", "half-up");
        const back = splitTax(inc.net, 180_000, "exclusive", "half-up");
        // Reconstructed gross is within 1 minor unit of the original (rounding).
        const diff = back.gross.minor - BigInt(grossMinor);
        expect(diff >= -1n && diff <= 1n).toBe(true);
      }),
    );
  });
});
