import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { parseCsv } from "./csv.js";
import {
  coerceRow,
  type EntitySpec,
  formatMinorToFixed,
  naturalKeyOf,
  parseFixedToMinor,
  resolveColumns,
  templateHeader,
  validateGrid,
} from "./import.js";

const products: EntitySpec = {
  id: "products",
  label: "Products",
  naturalKey: ["sku"],
  columns: [
    { key: "sku", label: "SKU", type: "string", required: true },
    { key: "name", label: "Name", type: "string", required: true },
    { key: "price", label: "Price", type: "money", scale: 2 },
    { key: "trackSerial", label: "Track serial", type: "boolean" },
    { key: "taxClass", label: "Tax class", type: "enum", enumValues: ["STD", "EXEMPT", "ZERO"] },
  ],
};

describe("parseFixedToMinor / formatMinorToFixed", () => {
  it("parses fixed-point decimals to minor units", () => {
    expect(parseFixedToMinor("1234.50", 2)).toBe(123450n);
    expect(parseFixedToMinor("0", 2)).toBe(0n);
    expect(parseFixedToMinor("-5", 2)).toBe(-500n);
    expect(parseFixedToMinor("1.005", 3)).toBe(1005n);
  });

  it("rejects floats with too many places and junk", () => {
    expect(parseFixedToMinor("1.005", 2)).toBeNull();
    expect(parseFixedToMinor("1,000.00", 2)).toBeNull();
    expect(parseFixedToMinor("abc", 2)).toBeNull();
    expect(parseFixedToMinor("", 2)).toBeNull();
  });

  it("round-trips through minor units without floats", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: -(10n ** 15n), max: 10n ** 15n }),
        fc.integer({ min: 0, max: 4 }),
        (minor, scale) => {
          const text = formatMinorToFixed(minor, scale);
          expect(parseFixedToMinor(text, scale)).toBe(minor);
        },
      ),
    );
  });
});

describe("resolveColumns", () => {
  it("matches headers case-insensitively and reports missing", () => {
    const header = ["sku", "Name", "Price"];
    const { index, missingHeaders } = resolveColumns(
      header,
      {
        entity: "products",
        columns: { sku: "SKU", name: "name", price: "price", taxClass: "Tax" },
      },
      products,
    );
    expect(index).toEqual({ sku: 0, name: 1, price: 2 });
    expect(missingHeaders).toEqual(["Tax"]);
  });
});

describe("coerceRow", () => {
  const resolved = {
    index: { sku: 0, name: 1, price: 2, trackSerial: 3, taxClass: 4 },
    missingHeaders: [],
  };

  it("coerces a good row", () => {
    const out = coerceRow(["A1", "Widget", "10.50", "yes", "std"], resolved, products, 2);
    expect(out).toEqual({
      ok: true,
      values: { sku: "A1", name: "Widget", price: 1050n, trackSerial: true, taxClass: "STD" },
    });
  });

  it("collects every cell error with row, column and reason", () => {
    const out = coerceRow(["", "", "x.y", "maybe", "VAT"], resolved, products, 5);
    expect(out.ok).toBe(false);
    if (out.ok) throw new Error("expected failure");
    const cols = out.errors.map((e) => e.column);
    expect(cols).toContain("SKU");
    expect(cols).toContain("Name");
    expect(cols).toContain("Price");
    expect(cols).toContain("Track serial");
    expect(cols).toContain("Tax class");
    expect(out.errors.every((e) => e.row === 5)).toBe(true);
  });
});

describe("validateGrid (dry run)", () => {
  const mapping = {
    entity: "products",
    columns: {
      sku: "SKU",
      name: "Name",
      price: "Price",
      trackSerial: "Track serial",
      taxClass: "Tax class",
    },
  };

  it("reports good and bad rows and collects typed records", () => {
    const csv = parseCsv(
      "SKU,Name,Price,Track serial,Tax class\n" +
        "A1,Widget,10.50,no,STD\n" +
        ",Missing SKU,1.00,no,STD\n" +
        "A2,Gadget,notnum,no,STD\n",
    );
    const { report, records } = validateGrid(csv, mapping, products, { collect: true });
    expect(report.totalRows).toBe(3);
    expect(report.okRows).toBe(1);
    expect(report.errorRows).toBe(2);
    expect(records?.get("A1")).toMatchObject({ name: "Widget", price: 1050n });
  });

  it("counts an in-file natural-key duplicate without inserting twice", () => {
    const csv = parseCsv(
      "SKU,Name,Price,Track serial,Tax class\nA1,One,1.00,no,STD\nA1,Two,2.00,no,STD\n",
    );
    const { report, records } = validateGrid(csv, mapping, products, { collect: true });
    expect(report.okRows).toBe(2);
    expect(report.duplicateRows).toBe(1);
    // Last write wins within the file (idempotent re-run).
    expect(records?.size).toBe(1);
    expect(records?.get("A1")).toMatchObject({ name: "Two", price: 200n });
  });

  it("skips wholly-empty rows", () => {
    const csv = parseCsv("SKU,Name,Price,Track serial,Tax class\nA1,One,1.00,no,STD\n,,,,\n");
    const { report } = validateGrid(csv, mapping, products);
    expect(report.totalRows).toBe(1);
  });
});

describe("templateHeader / naturalKeyOf", () => {
  it("template header is the column labels", () => {
    expect(templateHeader(products)).toEqual(["SKU", "Name", "Price", "Track serial", "Tax class"]);
  });
  it("natural key joins the key fields", () => {
    expect(naturalKeyOf({ sku: "A1", name: "x" }, products)).toBe("A1");
  });
});
