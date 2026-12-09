import { z } from "zod";

/**
 * Pricing/tax DTOs (T14), shared by the API and its clients/SDK: price levels,
 * the price list, tax rates with effective dates, and the tenant's pricing/VAT
 * settings. The calculation engine is `@comdigit/core`; these cover the inputs
 * the back office configures.
 *
 * Money (minor units) and rates (ppm) are integers carried as JSON-safe integers
 * (never a float). Dates are ISO strings on the wire.
 */

// ResourceParams (`{ id }`) is shared via the catalog DTOs in the barrel.

const name = z.string().min(1).max(200);
const code = z.string().min(1).max(64);
const minorAmount = z.number().int();
const ppm = z.number().int().min(0);
const isoDate = z.string().datetime();

// --- Price levels ----------------------------------------------------------

export const PriceLevel = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  sortOrder: z.number().int(),
  archivedAt: z.string().nullable(),
});
export type PriceLevel = z.infer<typeof PriceLevel>;

export const CreatePriceLevel = z.object({
  code,
  name,
  sortOrder: z.number().int().optional(),
});
export type CreatePriceLevel = z.infer<typeof CreatePriceLevel>;

export const UpdatePriceLevel = CreatePriceLevel.partial();
export type UpdatePriceLevel = z.infer<typeof UpdatePriceLevel>;

export const PriceLevelResponse = z.object({ priceLevel: PriceLevel });
export const ListPriceLevelsResponse = z.object({ priceLevels: z.array(PriceLevel) });

// --- Prices ----------------------------------------------------------------

export const Price = z.object({
  id: z.string().uuid(),
  variantId: z.string().uuid(),
  priceLevelId: z.string().uuid().nullable(),
  locationId: z.string().uuid().nullable(),
  unitId: z.string().uuid().nullable(),
  customerLevelId: z.string().uuid().nullable(),
  effectiveFrom: z.string(),
  effectiveTo: z.string().nullable(),
  unitPrice: minorAmount,
  currency: z.string(),
  archivedAt: z.string().nullable(),
});
export type Price = z.infer<typeof Price>;

export const CreatePrice = z.object({
  variantId: z.string().uuid(),
  priceLevelId: z.string().uuid().nullable().optional(),
  locationId: z.string().uuid().nullable().optional(),
  unitId: z.string().uuid().nullable().optional(),
  customerLevelId: z.string().uuid().nullable().optional(),
  effectiveFrom: isoDate.optional(),
  effectiveTo: isoDate.nullable().optional(),
  unitPrice: minorAmount,
  currency: z.string().length(3).optional(),
});
export type CreatePrice = z.infer<typeof CreatePrice>;

export const UpdatePrice = z.object({
  effectiveFrom: isoDate.optional(),
  effectiveTo: isoDate.nullable().optional(),
  unitPrice: minorAmount.optional(),
});
export type UpdatePrice = z.infer<typeof UpdatePrice>;

export const ListPricesQuery = z.object({ variantId: z.string().uuid() });
export type ListPricesQuery = z.infer<typeof ListPricesQuery>;

export const PriceResponse = z.object({ price: Price });
export const ListPricesResponse = z.object({ prices: z.array(Price) });

// --- Tax rates -------------------------------------------------------------

export const TaxRate = z.object({
  id: z.string().uuid(),
  taxClassId: z.string().uuid(),
  ppm: z.number().int(),
  effectiveFrom: z.string(),
  effectiveTo: z.string().nullable(),
});
export type TaxRate = z.infer<typeof TaxRate>;

export const CreateTaxRate = z.object({
  taxClassId: z.string().uuid(),
  ppm,
  effectiveFrom: isoDate.optional(),
  effectiveTo: isoDate.nullable().optional(),
});
export type CreateTaxRate = z.infer<typeof CreateTaxRate>;

export const ListTaxRatesQuery = z.object({ taxClassId: z.string().uuid() });
export type ListTaxRatesQuery = z.infer<typeof ListTaxRatesQuery>;

export const TaxRateResponse = z.object({ taxRate: TaxRate });
export const ListTaxRatesResponse = z.object({ taxRates: z.array(TaxRate) });

// --- Pricing / VAT settings ------------------------------------------------

export const PricingMode = z.enum(["inclusive", "exclusive"]);
export type PricingMode = z.infer<typeof PricingMode>;

export const CashRoundingStep = z.union([
  z.literal(1),
  z.literal(100),
  z.literal(500),
  z.literal(1000),
]);
export type CashRoundingStep = z.infer<typeof CashRoundingStep>;

export const PricingSettings = z.object({
  pricingMode: PricingMode,
  cashRoundingStep: CashRoundingStep,
  baseCurrency: z.string(),
  vatRegistered: z.boolean(),
  vatTin: z.string().nullable(),
  defaultTaxClassId: z.string().uuid().nullable(),
});
export type PricingSettings = z.infer<typeof PricingSettings>;

export const UpdatePricingSettings = z
  .object({
    pricingMode: PricingMode.optional(),
    cashRoundingStep: CashRoundingStep.optional(),
    baseCurrency: z.string().length(3).optional(),
    vatRegistered: z.boolean().optional(),
    // A 9-digit TIN (VAT-1), or null to clear it.
    vatTin: z
      .string()
      .regex(/^\d{9}$/)
      .nullable()
      .optional(),
    defaultTaxClassId: z.string().uuid().nullable().optional(),
  })
  .strict();
export type UpdatePricingSettings = z.infer<typeof UpdatePricingSettings>;

export const PricingSettingsResponse = z.object({ settings: PricingSettings });
