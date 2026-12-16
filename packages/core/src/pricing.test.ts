import { describe, expect, it } from "vitest";
import { money } from "./money.js";
import { convertUnitPrice, type PriceEntry, resolvePrice, resolveUnitPrice } from "./pricing.js";

const base = {
  variantId: "v1",
  priceLevelId: null,
  locationId: null,
  unitId: null,
  customerLevelId: null,
  effectiveFrom: 0,
  effectiveTo: null,
} as const;

function entry(partial: Partial<PriceEntry> & { unitPrice: PriceEntry["unitPrice"] }): PriceEntry {
  return { ...base, ...partial };
}

describe("resolvePrice", () => {
  it("returns the base price when nothing more specific matches", () => {
    const entries = [entry({ unitPrice: money(1000n) })];
    expect(resolvePrice(entries, { variantId: "v1", at: 100 })?.minor).toBe(1000n);
  });

  it("returns null for an unknown variant", () => {
    const entries = [entry({ unitPrice: money(1000n) })];
    expect(resolvePrice(entries, { variantId: "other", at: 100 })).toBeNull();
  });

  it("prefers the more specific entry", () => {
    const entries = [
      entry({ unitPrice: money(1000n) }),
      entry({ priceLevelId: "wholesale", unitPrice: money(900n) }),
      entry({ locationId: "L1", unitPrice: money(950n) }),
      entry({ customerLevelId: "gold", unitPrice: money(800n) }),
    ];
    // customer level wins over everything
    expect(
      resolvePrice(entries, {
        variantId: "v1",
        priceLevelId: "wholesale",
        locationId: "L1",
        customerLevelId: "gold",
        at: 100,
      })?.minor,
    ).toBe(800n);
    // price level beats location
    expect(
      resolvePrice(entries, {
        variantId: "v1",
        priceLevelId: "wholesale",
        locationId: "L1",
        at: 100,
      })?.minor,
    ).toBe(900n);
  });

  it("respects effective dates", () => {
    const entries = [
      entry({ effectiveFrom: 0, effectiveTo: 100, unitPrice: money(1000n) }),
      entry({ effectiveFrom: 100, effectiveTo: null, unitPrice: money(1200n) }),
    ];
    expect(resolvePrice(entries, { variantId: "v1", at: 50 })?.minor).toBe(1000n);
    expect(resolvePrice(entries, { variantId: "v1", at: 100 })?.minor).toBe(1200n);
    expect(resolvePrice(entries, { variantId: "v1", at: 150 })?.minor).toBe(1200n);
  });

  it("breaks an equal-specificity tie by latest effectiveFrom", () => {
    const entries = [
      entry({ effectiveFrom: 0, unitPrice: money(1000n) }),
      entry({ effectiveFrom: 50, unitPrice: money(1100n) }),
    ];
    expect(resolvePrice(entries, { variantId: "v1", at: 100 })?.minor).toBe(1100n);
  });
});

describe("unit conversion pricing", () => {
  it("converts a base price to a selling unit", () => {
    // 1 pack = 12 base units; base unit price 100 -> pack 1200
    expect(convertUnitPrice(money(100n), 12_000n, "half-up").minor).toBe(1200n);
  });

  it("rejects a non-positive factor", () => {
    expect(() => convertUnitPrice(money(100n), 0n, "half-up")).toThrow(RangeError);
  });

  it("resolveUnitPrice falls back to the converted base price", () => {
    const entries = [entry({ unitId: "base", unitPrice: money(100n) })];
    const price = resolveUnitPrice(
      entries,
      { variantId: "v1", unitId: "pack", at: 100 },
      { baseUnitId: "base", factorMilli: 12_000n },
    );
    expect(price?.minor).toBe(1200n);
  });

  it("resolveUnitPrice prefers a direct unit price", () => {
    const entries = [
      entry({ unitId: "base", unitPrice: money(100n) }),
      entry({ unitId: "pack", unitPrice: money(1150n) }),
    ];
    const price = resolveUnitPrice(
      entries,
      { variantId: "v1", unitId: "pack", at: 100 },
      { baseUnitId: "base", factorMilli: 12_000n },
    );
    expect(price?.minor).toBe(1150n);
  });

  it("resolveUnitPrice returns null without a conversion or base price", () => {
    const entries = [entry({ unitId: "base", unitPrice: money(100n) })];
    expect(resolveUnitPrice(entries, { variantId: "v1", unitId: "pack", at: 100 })).toBeNull();
    // asking for the base unit itself, no direct match for null-unit fallback path
    expect(
      resolveUnitPrice(
        [],
        { variantId: "v1", unitId: "pack", at: 100 },
        { baseUnitId: "base", factorMilli: 12_000n },
      ),
    ).toBeNull();
  });
});
