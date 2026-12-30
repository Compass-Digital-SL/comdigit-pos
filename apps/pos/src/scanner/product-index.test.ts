import { describe, expect, it } from "vitest";
import { type IndexVariant, ProductIndex, tokenize } from "./product-index.js";

function variant(
  over: Partial<IndexVariant> & Pick<IndexVariant, "variantId" | "name">,
): IndexVariant {
  return {
    productId: `p-${over.variantId}`,
    taxClassId: "standard",
    categoryId: null,
    mrpMinor: null,
    rxOnly: false,
    serialType: "none",
    batchTracked: false,
    sellByDecimal: false,
    units: [{ unitId: "piece", unitLabel: "pc", factorMilli: 1000n, unitPriceMinor: 10000 }],
    barcodes: [],
    ...over,
  };
}

describe("tokenize", () => {
  it("splits on non-alphanumerics and lowercases", () => {
    expect(tokenize("Panadol 500mg (10s)")).toEqual(["panadol", "500mg", "10s"]);
    expect(tokenize("  ")).toEqual([]);
  });
});

describe("ProductIndex barcode lookup", () => {
  it("resolves an exact barcode to variant and the scanned unit", () => {
    const idx = new ProductIndex();
    idx.load([
      variant({
        variantId: "v1",
        name: "Coca-Cola 400ml",
        units: [
          { unitId: "piece", unitLabel: "bottle", factorMilli: 1000n, unitPriceMinor: 15000 },
          { unitId: "box", unitLabel: "crate", factorMilli: 24000n, unitPriceMinor: 340000 },
        ],
        barcodes: [
          { code: "4006381333931", unitId: "piece" },
          { code: "5000112637922", unitId: "box" },
        ],
      }),
    ]);

    const pieceHit = idx.lookupBarcode("4006381333931");
    expect(pieceHit?.variant.variantId).toBe("v1");
    expect(pieceHit?.unit.unitId).toBe("piece");

    const boxHit = idx.lookupBarcode("5000112637922");
    expect(boxHit?.unit.unitId).toBe("box");
    expect(boxHit?.unit.unitPriceMinor).toBe(340000);
  });

  it("trims whitespace and misses unknown codes", () => {
    const idx = new ProductIndex();
    idx.load([
      variant({ variantId: "v1", name: "Milk", barcodes: [{ code: "123", unitId: "piece" }] }),
    ]);
    expect(idx.lookupBarcode("  123 ")?.variant.variantId).toBe("v1");
    expect(idx.lookupBarcode("999")).toBeUndefined();
  });

  it("reports catalogue size and barcode count", () => {
    const idx = new ProductIndex();
    idx.load([
      variant({ variantId: "v1", name: "A", barcodes: [{ code: "1", unitId: "piece" }] }),
      variant({
        variantId: "v2",
        name: "B",
        barcodes: [
          { code: "2", unitId: "piece" },
          { code: "3", unitId: "piece" },
        ],
      }),
    ]);
    expect(idx.size).toBe(2);
    expect(idx.barcodeCount).toBe(3);
  });
});

describe("ProductIndex search", () => {
  const idx = new ProductIndex();
  idx.load([
    variant({ variantId: "v1", name: "Panadol 500mg Tablet", sku: "PAN500" }),
    variant({ variantId: "v2", name: "Panadol Extra" }),
    variant({ variantId: "v3", name: "Piriton Syrup" }),
    variant({
      variantId: "v4",
      name: "Vitamin C 1000mg",
      barcodes: [{ code: "2001234500001", unitId: "piece" }],
    }),
  ]);

  it("matches a single prefix word", () => {
    const hits = idx.search("pan");
    expect(hits.map((h) => h.variant.variantId).sort()).toEqual(["v1", "v2"]);
  });

  it("ANDs complete words and prefixes the last", () => {
    expect(idx.search("panadol ext").map((h) => h.variant.variantId)).toEqual(["v2"]);
    expect(idx.search("panadol syrup")).toEqual([]);
  });

  it("finds by SKU token", () => {
    expect(idx.search("pan500").map((h) => h.variant.variantId)).toEqual(["v1"]);
  });

  it("surfaces a hand-typed barcode as a direct hit first", () => {
    const hits = idx.search("2001234500001");
    expect(hits[0]?.variant.variantId).toBe("v4");
  });

  it("ranks a name that starts with the query above one that merely contains it", () => {
    const local = new ProductIndex();
    local.load([
      variant({ variantId: "a", name: "Red Apple" }),
      variant({ variantId: "b", name: "Apple Juice" }),
    ]);
    expect(local.search("apple")[0]?.variant.variantId).toBe("b");
  });

  it("returns empty for blank queries and honours the limit", () => {
    expect(idx.search("   ")).toEqual([]);
    expect(idx.search("a", 1).length).toBeLessThanOrEqual(1);
  });
});

describe("ProductIndex incremental updates", () => {
  it("upsert replaces a variant and reindexes its tokens and barcodes", () => {
    const idx = new ProductIndex();
    idx.load([
      variant({ variantId: "v1", name: "Old Name", barcodes: [{ code: "111", unitId: "piece" }] }),
    ]);
    idx.upsert([
      variant({ variantId: "v1", name: "New Name", barcodes: [{ code: "222", unitId: "piece" }] }),
    ]);

    expect(idx.search("old")).toEqual([]);
    expect(idx.search("new").map((h) => h.variant.variantId)).toEqual(["v1"]);
    expect(idx.lookupBarcode("111")).toBeUndefined();
    expect(idx.lookupBarcode("222")?.variant.variantId).toBe("v1");
    expect(idx.size).toBe(1);
  });

  it("remove deletes a tombstoned variant from all structures", () => {
    const idx = new ProductIndex();
    idx.load([
      variant({ variantId: "v1", name: "Keep", barcodes: [{ code: "1", unitId: "piece" }] }),
      variant({ variantId: "v2", name: "Drop", barcodes: [{ code: "2", unitId: "piece" }] }),
    ]);
    idx.remove(["v2"]);
    expect(idx.size).toBe(1);
    expect(idx.search("drop")).toEqual([]);
    expect(idx.lookupBarcode("2")).toBeUndefined();
    expect(idx.search("keep").map((h) => h.variant.variantId)).toEqual(["v1"]);
  });

  it("keeps a shared token when only one of two variants is removed", () => {
    const idx = new ProductIndex();
    idx.load([
      variant({ variantId: "v1", name: "Fresh Milk" }),
      variant({ variantId: "v2", name: "Fresh Bread" }),
    ]);
    idx.remove(["v1"]);
    expect(idx.search("fresh").map((h) => h.variant.variantId)).toEqual(["v2"]);
  });
});
