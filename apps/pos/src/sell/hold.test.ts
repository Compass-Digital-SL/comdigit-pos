import { describe, expect, it } from "vitest";
import { HoldStore, heldLabel } from "./hold.js";
import type { SaleDraft, SaleLine } from "./types.js";

function draftWith(lines: number, customerName?: string): SaleDraft {
  const line = (i: number): SaleLine => ({
    lineId: `L${i}`,
    variantId: `v${i}`,
    productId: null,
    categoryId: null,
    name: `Item ${i}`,
    unitId: "piece",
    unitLabel: "pc",
    factorMilli: 1000n,
    basePriceMinor: 1000,
    taxClassId: null,
    mrpMinor: null,
    rxOnly: false,
    serialType: "none",
    batchTracked: false,
    sellByDecimal: false,
    qtyMilli: 1000n,
    serials: [],
    batch: [],
    overrides: [],
  });
  return {
    currency: "LKR",
    lines: Array.from({ length: lines }, (_, i) => line(i)),
    ...(customerName
      ? { customer: { customerId: "c1", name: customerName, phone: "0770000000" } }
      : {}),
  };
}

describe("heldLabel", () => {
  it("uses the customer name when attached", () => {
    expect(heldLabel(draftWith(2, "Nimal"))).toBe("Nimal");
  });
  it("falls back to a line count", () => {
    expect(heldLabel(draftWith(1))).toBe("1 line");
    expect(heldLabel(draftWith(3))).toBe("3 lines");
  });
});

describe("HoldStore", () => {
  let n = 0;
  const ids = () => `h${++n}`;

  it("holds, lists newest-first, and recalls once", () => {
    n = 0;
    const store = new HoldStore(ids);
    store.hold(draftWith(1), "2026-12-30T09:00:00.000Z");
    store.hold(draftWith(2), "2026-12-30T09:05:00.000Z");
    expect(store.list().map((h) => h.id)).toEqual(["h2", "h1"]);

    const recalled = store.recall("h1");
    expect(recalled?.draft.lines).toHaveLength(1);
    expect(store.recall("h1")).toBeUndefined(); // gone after recall
    expect(store.size).toBe(1);
  });

  it("refuses to hold an empty sale", () => {
    const store = new HoldStore(ids);
    expect(() => store.hold(draftWith(0), "2026-12-30T09:00:00.000Z")).toThrow();
  });
});
