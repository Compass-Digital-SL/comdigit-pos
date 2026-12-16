import { boolean, char, integer, jsonb, pgEnum, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { money, tenantTable } from "./_helpers.js";

/**
 * The `catalog` module schema (T13): categories (tree), brands, tax classes,
 * units and conversions, products and variants, barcodes, pharmacy attributes,
 * custom-field definitions and product images. Each is built with
 * {@link tenantTable}, so it inherits the standard columns and is registered for
 * FORCE RLS + the row_version trigger + per-role grants (applied by migrate()).
 * The CREATE TABLE DDL — the source of truth, incl. the composite same-tenant
 * foreign keys and search indexes — lives in migrations/0009_catalog.sql; these
 * definitions mirror it for typed access and to register the tables with the
 * isolation suite.
 *
 * The enum value sets mirror the Postgres enums created in 0009_catalog.sql.
 */

export const barcodeSymbology = pgEnum("barcode_symbology", ["ean13", "ean8", "upca", "code128"]);
export const warrantyType = pgEnum("warranty_type", ["none", "manufacturer", "seller"]);
export const customFieldEntity = pgEnum("custom_field_entity", ["product", "variant"]);
export const customFieldType = pgEnum("custom_field_type", [
  "text",
  "number",
  "boolean",
  "select",
  "date",
]);

/** A product category; a tree via the nullable same-tenant parent_id. */
export const categories = tenantTable("categories", {
  parentId: uuid("parent_id"),
  code: text("code").notNull(),
  name: text("name").notNull(),
  isMedicine: boolean("is_medicine").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});

/** A product brand/manufacturer. */
export const brands = tenantTable("brands", {
  code: text("code").notNull(),
  name: text("name").notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});

/** A named tax treatment (rates with effective dates are configured in T14). */
export const taxClasses = tenantTable("tax_classes", {
  code: text("code").notNull(),
  name: text("name").notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});

/** A unit of measure; allowsDecimal marks a measure sold by decimal quantity. */
export const units = tenantTable("units", {
  code: text("code").notNull(),
  name: text("name").notNull(),
  allowsDecimal: boolean("allows_decimal").notNull().default(false),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});

/** A conversion 1 fromUnit = factorMilli/1000 toUnit (integer milli units). */
export const unitConversions = tenantTable("unit_conversions", {
  fromUnitId: uuid("from_unit_id").notNull(),
  toUnitId: uuid("to_unit_id").notNull(),
  factorMilli: money("factor_milli").notNull(),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});

/** A sellable product; flags drive serials/batches/decimal/pharmacy behaviour. */
export const products = tenantTable("products", {
  sku: text("sku").notNull(),
  name: text("name").notNull(),
  description: text("description"),
  categoryId: uuid("category_id"),
  brandId: uuid("brand_id"),
  taxClassId: uuid("tax_class_id"),
  baseUnitId: uuid("base_unit_id"),
  trackSerial: boolean("track_serial").notNull().default(false),
  trackBatch: boolean("track_batch").notNull().default(false),
  sellByDecimal: boolean("sell_by_decimal").notNull().default(false),
  rxOnly: boolean("rx_only").notNull().default(false),
  controlledSchedule: text("controlled_schedule"),
  warrantyMonths: integer("warranty_months"),
  warrantyType: warrantyType("warranty_type").notNull().default("none"),
  custom: jsonb("custom").notNull().default({}),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});

/** A product variant (attribute values); every product has at least one. */
export const variants = tenantTable("variants", {
  productId: uuid("product_id").notNull(),
  sku: text("sku").notNull(),
  name: text("name"),
  attributes: jsonb("attributes").notNull().default({}),
  isDefault: boolean("is_default").notNull().default(false),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});

/** A barcode for a variant, optionally per unit; unique per tenant. */
export const barcodes = tenantTable("barcodes", {
  variantId: uuid("variant_id").notNull(),
  unitId: uuid("unit_id"),
  code: text("code").notNull(),
  symbology: barcodeSymbology("symbology").notNull(),
  isPrimary: boolean("is_primary").notNull().default(false),
});

/** Pharmacy attributes for a product (one row per product); MRP in minor units. */
export const pharmacyAttributes = tenantTable("pharmacy_attributes", {
  productId: uuid("product_id").notNull(),
  genericName: text("generic_name"),
  strength: text("strength"),
  dosageForm: text("dosage_form"),
  packSize: text("pack_size"),
  nmraRegistrationNo: text("nmra_registration_no"),
  mrp: money("mrp"),
  currency: char("currency", { length: 3 }).notNull().default("LKR"),
});

/** A tenant-defined custom field on products or variants. */
export const customFieldDefs = tenantTable("custom_field_defs", {
  entity: customFieldEntity("entity").notNull(),
  key: text("key").notNull(),
  label: text("label").notNull(),
  fieldType: customFieldType("field_type").notNull(),
  options: jsonb("options").notNull().default([]),
  required: boolean("required").notNull().default(false),
  sortOrder: integer("sort_order").notNull().default(0),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});

/** Metadata for a validated, re-encoded product image (bytes in object store). */
export const productImages = tenantTable("product_images", {
  productId: uuid("product_id").notNull(),
  storageKey: text("storage_key").notNull(),
  contentType: text("content_type").notNull(),
  byteSize: integer("byte_size").notNull(),
  width: integer("width"),
  height: integer("height"),
  sortOrder: integer("sort_order").notNull().default(0),
  isPrimary: boolean("is_primary").notNull().default(false),
});
