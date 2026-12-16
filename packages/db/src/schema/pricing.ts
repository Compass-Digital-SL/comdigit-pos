import { boolean, char, integer, pgEnum, text, timestamp, uuid } from "drizzle-orm/pg-core";
import { money, tenantTable } from "./_helpers.js";

/**
 * The `pricing` module schema (T14): price levels, the price list, tax rates with
 * effective dates, and the tenant's pricing/VAT settings. These are the inputs
 * the shared pricing engine (`@comdigit/core`) reads; the calculation lives in
 * core and is shared with the offline POS. Built with {@link tenantTable}, so
 * each inherits the standard columns and FORCE RLS + row_version + grants.
 *
 * The CREATE TABLE DDL — the source of truth, incl. composite same-tenant FKs —
 * lives in migrations/0010_pricing.sql; these mirror it for typed access and to
 * register the tables with the isolation suite. Money is bigint minor units;
 * rates are integer ppm (ADR-0008).
 */

export const pricingMode = pgEnum("pricing_mode", ["inclusive", "exclusive"]);

/** A price level (retail / wholesale / trade). */
export const priceLevels = tenantTable("price_levels", {
  code: text("code").notNull(),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});

/** A scoped unit price with effective dates; null scope columns mean "any". */
export const prices = tenantTable("prices", {
  variantId: uuid("variant_id").notNull(),
  priceLevelId: uuid("price_level_id"),
  locationId: uuid("location_id"),
  unitId: uuid("unit_id"),
  customerLevelId: uuid("customer_level_id"),
  effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull().defaultNow(),
  effectiveTo: timestamp("effective_to", { withTimezone: true }),
  unitPrice: money("unit_price").notNull(),
  currency: char("currency", { length: 3 }).notNull().default("LKR"),
  archivedAt: timestamp("archived_at", { withTimezone: true }),
});

/** A tax rate (ppm) for a tax class, effective over a date range. */
export const taxRates = tenantTable("tax_rates", {
  taxClassId: uuid("tax_class_id").notNull(),
  ppm: integer("ppm").notNull(),
  effectiveFrom: timestamp("effective_from", { withTimezone: true }).notNull().defaultNow(),
  effectiveTo: timestamp("effective_to", { withTimezone: true }),
});

/** One row per tenant: pricing mode, cash rounding, VAT registration + TIN. */
export const pricingSettings = tenantTable("pricing_settings", {
  pricingMode: pricingMode("pricing_mode").notNull().default("inclusive"),
  cashRoundingStep: integer("cash_rounding_step").notNull().default(1),
  baseCurrency: char("base_currency", { length: 3 }).notNull().default("LKR"),
  vatRegistered: boolean("vat_registered").notNull().default(false),
  vatTin: text("vat_tin"),
  defaultTaxClassId: uuid("default_tax_class_id"),
});
