import { MrpExceededError } from "@comdigit/core";
import { describe, expect, it } from "vitest";
import type { IndexUnit, IndexVariant } from "../scanner/product-index.js";
import {
  addLine,
  computeTotals,
  emptyDraft,
  lineMrpMinor,
  type SellPricingContext,
  SellStore,
  setLineDiscount,
  setOrderDiscount,
  setPriceOverride,
  setQty,
} from "./cart-store.js";
import { lineFromMatch, type SaleLine } from "./types.js";

const CTX: SellPricingContext = {
  pricingMode: "exclusive",
  taxRates: [],
  at: Date.parse("2026-12-30T00:00:00Z"),
  rounding: "half-up",
};

function ctxWithTax(ppm: number): SellPricingContext {
  return {
    ...CTX,
    taxRates: [{ taxClassId: "standard", ppm, effectiveFrom: 0, effectiveTo: null }],
  };
}

function unit(over: Partial<IndexUnit> = {}): IndexUnit {
  return { unitId: "piece", unitLabel: "pc", factorMilli: 1000n, unitPriceMinor: 10000, ...over };
}

function variant(over: Partial<IndexVariant> & Pick<IndexVariant, "variantId">): IndexVariant {
  return {
    productId: `p-${over.variantId}`,
    name: `Item ${over.variantId}`,
    taxClassId: "standard",
    categoryId: null,
    mrpMinor: null,
    rxOnly: false,
    serialType: "none",
    batchTracked: false,
    sellByDecimal: false,
    units: [unit()],
    barcodes: [],
    ...over,
  };
}

function line(over: Partial<SaleLine> = {}): SaleLine {
  const base = lineFromMatch("L1", variant({ variantId: "v1" }), unit(), 1000n);
  return { ...base, ...over };
}

let seq = 0;
const ids = () => `id-${++seq}`;

describe("computeTotals — pricing through core", () => {
  it("prices a whole-unit line (exclusive, no tax)", () => {
    const draft = addLine(emptyDraft(), line({ qtyMilli: 2000n })); // 2 × 10000
    expect(computeTotals(draft, CTX).total.minor).toBe(20000n);
  });

  it("prices a decimal quantity with unit conversion (2.75 m cable)", () => {
    // Cable by the metre: unit price Rs 200.00/m, 2.75 m.
    const cable = line({
      lineId: "cab",
      sellByDecimal: true,
      basePriceMinor: 20000,
      unitLabel: "m",
      qtyMilli: 2750n,
    });
    const draft = addLine(emptyDraft(), cable);
    // 20000 × 2.75 = 55000 minor units.
    expect(computeTotals(draft, CTX).total.minor).toBe(55000n);
  });

  it("adds 18% tax in exclusive mode", () => {
    const draft = addLine(emptyDraft(), line({ qtyMilli: 1000n }));
    const totals = computeTotals(draft, ctxWithTax(180000));
    expect(totals.net.minor).toBe(10000n);
    expect(totals.taxTotal.minor).toBe(1800n);
    expect(totals.total.minor).toBe(11800n);
  });

  it("applies a line discount", () => {
    const draft = addLine(emptyDraft(), line({ lineDiscount: { kind: "percent", ppm: 100000 } }));
    // 10% off 10000 = 1000 off → 9000.
    expect(computeTotals(draft, CTX).total.minor).toBe(9000n);
  });

  it("applies and allocates an order discount", () => {
    let draft = emptyDraft();
    draft = addLine(draft, line({ lineId: "a", basePriceMinor: 6000 }));
    draft = addLine(draft, line({ lineId: "b", variantId: "v2", basePriceMinor: 4000 }));
    draft = setOrderDiscount(draft, { kind: "amount", amount: { minor: 1000n, currency: "LKR" } });
    expect(computeTotals(draft, CTX).total.minor).toBe(9000n);
  });
});

describe("MRP cap (PH-2)", () => {
  it("permits a price at the MRP but throws one minor unit above it", () => {
    const atCap = line({ mrpMinor: 10000, priceOverrideMinor: 10000 });
    expect(() => computeTotals(addLine(emptyDraft(), atCap), CTX)).not.toThrow();

    const overCap = line({ mrpMinor: 10000, priceOverrideMinor: 10001 });
    expect(() => computeTotals(addLine(emptyDraft(), overCap), CTX)).toThrow(MrpExceededError);
  });

  it("scales the MRP ceiling to the selling unit by pack factor", () => {
    // Product MRP Rs 100.00 per piece; a box of 12 is capped at Rs 1200.00.
    const box = line({ mrpMinor: 10000, factorMilli: 12000n });
    expect(lineMrpMinor(box)).toBe(120000n);
    const boxAtCap = { ...box, priceOverrideMinor: 120000 };
    expect(() => computeTotals(addLine(emptyDraft(), boxAtCap), CTX)).not.toThrow();
    const boxOver = { ...box, priceOverrideMinor: 120001 };
    expect(() => computeTotals(addLine(emptyDraft(), boxOver), CTX)).toThrow(MrpExceededError);
  });

  it("uses the strictest batch MRP override over the product MRP", () => {
    const l = line({
      mrpMinor: 10000,
      batch: [
        { batchId: "b1", qtyMilli: 500n, expiry: "2027-06-30", mrpOverrideMinor: 9500 },
        { batchId: "b2", qtyMilli: 500n, expiry: "2027-07-31", mrpOverrideMinor: 9800 },
      ],
    });
    expect(lineMrpMinor(l)).toBe(9500n);
  });
});

describe("pure reducers", () => {
  it("setQty rejects a non-positive quantity", () => {
    expect(() => setQty(addLine(emptyDraft(), line()), "L1", 0n)).toThrow(RangeError);
  });

  it("setPriceOverride sets then clears", () => {
    let draft = addLine(emptyDraft(), line());
    draft = setPriceOverride(draft, "L1", 12345);
    expect(draft.lines[0]?.priceOverrideMinor).toBe(12345);
    draft = setPriceOverride(draft, "L1", undefined);
    expect(draft.lines[0]?.priceOverrideMinor).toBeUndefined();
  });

  it("setLineDiscount sets then clears", () => {
    let draft = addLine(emptyDraft(), line());
    draft = setLineDiscount(draft, "L1", { kind: "percent", ppm: 50000 });
    expect(draft.lines[0]?.lineDiscount).toEqual({ kind: "percent", ppm: 50000 });
    draft = setLineDiscount(draft, "L1", undefined);
    expect(draft.lines[0]?.lineDiscount).toBeUndefined();
  });
});

describe("SellStore", () => {
  it("merges a repeated plain scan into one line's quantity", () => {
    seq = 0;
    const store = new SellStore({ newId: ids });
    const v = variant({ variantId: "v1" });
    store.addItem(v, unit(), 1000n);
    store.addItem(v, unit(), 1000n);
    expect(store.getState().draft.lines).toHaveLength(1);
    expect(store.getState().draft.lines[0]?.qtyMilli).toBe(2000n);
  });

  it("keeps serial-tracked scans on separate lines", () => {
    seq = 0;
    const store = new SellStore({ newId: ids });
    const v = variant({ variantId: "phone", serialType: "imei" });
    store.addItem(v, unit(), 1000n);
    store.addItem(v, unit(), 1000n);
    expect(store.getState().draft.lines).toHaveLength(2);
  });

  it("notifies subscribers and tracks selection", () => {
    seq = 0;
    const store = new SellStore({ newId: ids });
    let ticks = 0;
    store.subscribe(() => ticks++);
    const id = store.addItem(variant({ variantId: "v1" }), unit(), 1000n);
    expect(store.getState().selectedLineId).toBe(id);
    expect(ticks).toBe(1);
  });

  it("move wraps nothing and clamps within bounds", () => {
    seq = 0;
    const store = new SellStore({ newId: ids });
    store.addItem(variant({ variantId: "v1" }), unit(), 1000n);
    store.addItem(variant({ variantId: "v2" }), unit(), 1000n);
    store.move(1); // already at last → clamp
    expect(store.selectedLine()?.variantId).toBe("v2");
    store.move(-1);
    expect(store.selectedLine()?.variantId).toBe("v1");
  });

  it("apply re-selects the last line when the selected one is removed", () => {
    seq = 0;
    const store = new SellStore({ newId: ids });
    const first = store.addItem(variant({ variantId: "v1" }), unit(), 1000n);
    store.addItem(variant({ variantId: "v2" }), unit(), 1000n);
    store.select(first);
    store.apply((d) => ({ ...d, lines: d.lines.filter((l) => l.lineId !== first) }));
    expect(store.getState().selectedLineId).not.toBe(first);
    expect(store.getState().draft.lines).toHaveLength(1);
  });
});
