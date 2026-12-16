import type { ImportEntity } from "@comdigit/contracts";
import type { ColumnSpec, EntitySpec } from "@comdigit/core";

/**
 * The authoritative entity specifications for the import/export tooling (T16) —
 * the catalogue entities that ship now. Each {@link EntitySpec} declares its
 * columns (label, type, whether required) and the natural key that makes a
 * re-run idempotent. The pure framework in `@comdigit/core` reads these to
 * validate a file; the adapters (./adapters.ts) read them to write the rows; the
 * list-entities route exposes them to the wizard as {@link ImportEntity} DTOs.
 *
 * Foreign references are carried by *code* / *SKU* (human-stable, export-stable),
 * never by internal UUID, so a file round-trips through export → edit → import.
 * The adapters resolve those codes to ids and report an unknown reference as a
 * row-level error (with row + column + reason), both in the dry run and on commit.
 */

const col = (
  key: string,
  label: string,
  type: ColumnSpec["type"],
  opts: Partial<ColumnSpec> = {},
): ColumnSpec => ({ key, label, type, ...opts });

const categories: EntitySpec = {
  id: "categories",
  label: "Categories",
  naturalKey: ["code"],
  columns: [
    col("code", "Code", "string", { required: true, example: "BEVERAGES" }),
    col("name", "Name", "string", { required: true, example: "Beverages" }),
    col("parentCode", "Parent code", "string", { example: "" }),
    col("isMedicine", "Is medicine", "boolean", { example: "no" }),
    col("sortOrder", "Sort order", "integer", { example: "0" }),
  ],
};

const products: EntitySpec = {
  id: "products",
  label: "Products",
  naturalKey: ["sku"],
  columns: [
    col("sku", "SKU", "string", { required: true, example: "SKU-0001" }),
    col("name", "Name", "string", { required: true, example: "Ceylon Tea 100g" }),
    col("description", "Description", "string"),
    col("categoryCode", "Category code", "string", { example: "BEVERAGES" }),
    col("brandCode", "Brand code", "string", { example: "" }),
    col("taxClassCode", "Tax class code", "string", { example: "STD" }),
    col("baseUnitCode", "Base unit code", "string", { example: "PCS" }),
    col("trackSerial", "Track serial", "boolean", { example: "no" }),
    col("trackBatch", "Track batch", "boolean", { example: "no" }),
    col("sellByDecimal", "Sell by decimal", "boolean", { example: "no" }),
    col("rxOnly", "Prescription only", "boolean", { example: "no" }),
    col("warrantyMonths", "Warranty months", "integer"),
    col("warrantyType", "Warranty type", "enum", {
      enumValues: ["none", "manufacturer", "seller"],
      example: "none",
    }),
  ],
};

const variants: EntitySpec = {
  id: "variants",
  label: "Variants",
  naturalKey: ["sku"],
  columns: [
    col("sku", "Variant SKU", "string", { required: true, example: "SKU-0001-RED" }),
    col("productSku", "Product SKU", "string", { required: true, example: "SKU-0001" }),
    col("name", "Name", "string", { example: "Red" }),
  ],
};

const barcodes: EntitySpec = {
  id: "barcodes",
  label: "Barcodes",
  naturalKey: ["code"],
  columns: [
    col("code", "Barcode", "string", { required: true, example: "4006381333931" }),
    col("variantSku", "Variant SKU", "string", { required: true, example: "SKU-0001" }),
    col("unitCode", "Unit code", "string", { example: "" }),
    col("isPrimary", "Primary", "boolean", { example: "yes" }),
  ],
};

const prices: EntitySpec = {
  id: "prices",
  label: "Prices",
  naturalKey: ["variantSku", "priceLevelCode"],
  columns: [
    col("variantSku", "Variant SKU", "string", { required: true, example: "SKU-0001" }),
    col("priceLevelCode", "Price level code", "string", { example: "" }),
    col("unitPrice", "Unit price", "money", { required: true, scale: 2, example: "250.00" }),
  ],
};

/** All catalogue entity specs, keyed by id. */
export const ENTITY_SPECS: Record<string, EntitySpec> = {
  categories,
  products,
  variants,
  barcodes,
  prices,
};

/** The entity ids the importer/exporter supports, in wizard order. */
export const ENTITY_ORDER = ["categories", "products", "variants", "barcodes", "prices"] as const;

export function entitySpec(id: string): EntitySpec | undefined {
  return ENTITY_SPECS[id];
}

/** Project an {@link EntitySpec} to the {@link ImportEntity} DTO the wizard reads. */
export function toEntityDto(spec: EntitySpec): ImportEntity {
  return {
    id: spec.id as ImportEntity["id"],
    label: spec.label,
    columns: spec.columns.map((c) => ({
      key: c.key,
      label: c.label,
      type: c.type,
      required: c.required ?? false,
      ...(c.enumValues ? { enumValues: [...c.enumValues] } : {}),
      ...(c.example !== undefined ? { example: c.example } : {}),
    })),
    naturalKey: [...spec.naturalKey],
  };
}
