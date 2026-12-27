import type {
  CreatePrice,
  CreatePriceLevel,
  CreateTaxRate,
  Price,
  PriceLevel,
  PricingSettings,
  TaxRate,
  UpdatePrice,
  UpdatePriceLevel,
  UpdatePricingSettings,
} from "@comdigit/contracts";
import { ApiError, BadRequestError, ConflictError, NotFoundError } from "../../errors.js";
import {
  assertDefaultPricesAllowed,
  assertLocationAllowed,
  permittedLocations,
} from "../../location-scope.js";
import type { RouteContext } from "../../registry/define-route.js";
import { isModuleEnabled } from "../settings/index.js";

/**
 * The `pricing` module service (T14): price levels, the price list, tax rates and
 * the tenant pricing/VAT settings. Every function runs under the request's RLS tx.
 * Pricing lives in the always-on `catalog` surface (reads `catalog.read`, writes
 * `catalog.manage`), but scope dimensions are gated by their module: a price
 * scoped to a price level / customer level needs `price-levels`, to a location
 * needs `multi-location`, to a selling unit needs `units-conversion`. A dimension
 * set while its module is off is rejected (422), so stored prices always match
 * the licensed feature set.
 */

class FeatureDisabledError extends ApiError {
  constructor(field: string, moduleId: string) {
    super({
      status: 422,
      code: "module-feature-disabled",
      title: "Unprocessable Entity",
      detail: `'${field}' requires the '${moduleId}' module, which is not enabled.`,
    });
  }
}

function asDbError(err: unknown): never {
  const e = err as { code?: string; constraint_name?: string };
  if (e?.code === "23505") {
    throw new ConflictError("A record with these unique values already exists.", "code-taken");
  }
  if (e?.code === "23503") {
    throw new BadRequestError("A referenced record does not exist for this tenant.");
  }
  if (e?.code === "23514") {
    throw new BadRequestError("The effective window is invalid (end must be after start).");
  }
  throw err;
}

const num = (v: unknown): number => Number(v);
const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);
const isoReq = (v: unknown): string => new Date(v as string).toISOString();

async function enabled(ctx: RouteContext, moduleId: string): Promise<boolean> {
  return isModuleEnabled(ctx.tx, ctx.tenantId, moduleId);
}

// =====================================================================
// Price levels
// =====================================================================

type PriceLevelRow = {
  id: string;
  code: string;
  name: string;
  sort_order: number;
  archived_at: string | null;
};
const toPriceLevel = (r: PriceLevelRow): PriceLevel => ({
  id: r.id,
  code: r.code,
  name: r.name,
  sortOrder: num(r.sort_order),
  archivedAt: iso(r.archived_at),
});

export async function listPriceLevels(ctx: RouteContext): Promise<PriceLevel[]> {
  const rows = (await ctx.tx`
    select id, code, name, sort_order, archived_at
    from price_levels where archived_at is null order by sort_order asc, code asc limit 1000
  `) as unknown as PriceLevelRow[];
  return rows.map(toPriceLevel);
}

export async function getPriceLevel(ctx: RouteContext, id: string): Promise<PriceLevel> {
  const rows = (await ctx.tx`
    select id, code, name, sort_order, archived_at from price_levels where id = ${id}
  `) as unknown as PriceLevelRow[];
  if (!rows[0]) throw new NotFoundError(`price level ${id} not found`);
  return toPriceLevel(rows[0]);
}

export async function createPriceLevel(
  ctx: RouteContext,
  body: CreatePriceLevel,
): Promise<PriceLevel> {
  if (!(await enabled(ctx, "price-levels")))
    throw new FeatureDisabledError("priceLevel", "price-levels");
  try {
    const rows = (await ctx.tx`
      insert into price_levels (tenant_id, code, name, sort_order)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${body.code}, ${body.name}, ${body.sortOrder ?? 0})
      returning id, code, name, sort_order, archived_at
    `) as unknown as PriceLevelRow[];
    return toPriceLevel(rows[0] as PriceLevelRow);
  } catch (err) {
    asDbError(err);
  }
}

export async function updatePriceLevel(
  ctx: RouteContext,
  id: string,
  body: UpdatePriceLevel,
): Promise<PriceLevel> {
  try {
    const rows = (await ctx.tx`
      update price_levels set
        code = ${body.code ?? ctx.tx`code`},
        name = ${body.name ?? ctx.tx`name`},
        sort_order = ${body.sortOrder ?? ctx.tx`sort_order`}
      where id = ${id}
      returning id, code, name, sort_order, archived_at
    `) as unknown as PriceLevelRow[];
    if (!rows[0]) throw new NotFoundError(`price level ${id} not found`);
    return toPriceLevel(rows[0]);
  } catch (err) {
    asDbError(err);
  }
}

export async function archivePriceLevel(ctx: RouteContext, id: string): Promise<PriceLevel> {
  const rows = (await ctx.tx`
    update price_levels set archived_at = now() where id = ${id}
    returning id, code, name, sort_order, archived_at
  `) as unknown as PriceLevelRow[];
  if (!rows[0]) throw new NotFoundError(`price level ${id} not found`);
  return toPriceLevel(rows[0]);
}

// =====================================================================
// Prices
// =====================================================================

type PriceRow = {
  id: string;
  variant_id: string;
  price_level_id: string | null;
  location_id: string | null;
  unit_id: string | null;
  customer_level_id: string | null;
  effective_from: string;
  effective_to: string | null;
  unit_price: string | number | bigint;
  currency: string;
  archived_at: string | null;
};
const toPrice = (r: PriceRow): Price => ({
  id: r.id,
  variantId: r.variant_id,
  priceLevelId: r.price_level_id,
  locationId: r.location_id,
  unitId: r.unit_id,
  customerLevelId: r.customer_level_id,
  effectiveFrom: isoReq(r.effective_from),
  effectiveTo: iso(r.effective_to),
  unitPrice: Number(r.unit_price),
  currency: r.currency,
  archivedAt: iso(r.archived_at),
});

/** The caller's locations' prices, plus the default prices every location uses. */
export async function listPrices(ctx: RouteContext, variantId: string): Promise<Price[]> {
  const locs = permittedLocations(ctx);
  const rows = (await ctx.tx`
    select id, variant_id, price_level_id, location_id, unit_id, customer_level_id,
           effective_from, effective_to, unit_price, currency, archived_at
    from prices where variant_id = ${variantId} and archived_at is null
      and (${locs}::uuid[] is null or location_id is null or location_id = any(${locs}::uuid[]))
    order by effective_from desc limit 1000
  `) as unknown as PriceRow[];
  return rows.map(toPrice);
}

/** Check the caller may set a price at a location; `null` is the default price. */
async function assertPriceLocation(ctx: RouteContext, locationId: string | null): Promise<void> {
  if (locationId === null) await assertDefaultPricesAllowed(ctx);
  else assertLocationAllowed(ctx, locationId);
}

/** {@link assertPriceLocation} for an existing price. */
async function assertPriceAllowed(ctx: RouteContext, id: string): Promise<void> {
  const rows = (await ctx.tx`
    select location_id from prices where id = ${id}
  `) as unknown as { location_id: string | null }[];
  if (!rows[0]) throw new NotFoundError(`price ${id} not found`);
  await assertPriceLocation(ctx, rows[0].location_id);
}

export async function createPrice(ctx: RouteContext, body: CreatePrice): Promise<Price> {
  await assertPriceLocation(ctx, body.locationId ?? null);
  if (body.priceLevelId && !(await enabled(ctx, "price-levels")))
    throw new FeatureDisabledError("priceLevelId", "price-levels");
  if (body.customerLevelId && !(await enabled(ctx, "price-levels")))
    throw new FeatureDisabledError("customerLevelId", "price-levels");
  if (body.locationId && !(await enabled(ctx, "multi-location")))
    throw new FeatureDisabledError("locationId", "multi-location");
  if (body.unitId && !(await enabled(ctx, "units-conversion")))
    throw new FeatureDisabledError("unitId", "units-conversion");
  try {
    const rows = (await ctx.tx`
      insert into prices (
        tenant_id, variant_id, price_level_id, location_id, unit_id, customer_level_id,
        effective_from, effective_to, unit_price, currency
      ) values (
        nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${body.variantId}, ${body.priceLevelId ?? null}, ${body.locationId ?? null},
        ${body.unitId ?? null}, ${body.customerLevelId ?? null},
        ${body.effectiveFrom ? new Date(body.effectiveFrom) : ctx.tx`now()`},
        ${body.effectiveTo ? new Date(body.effectiveTo) : null},
        ${body.unitPrice}, ${body.currency ?? "LKR"}
      )
      returning id, variant_id, price_level_id, location_id, unit_id, customer_level_id,
                effective_from, effective_to, unit_price, currency, archived_at
    `) as unknown as PriceRow[];
    return toPrice(rows[0] as PriceRow);
  } catch (err) {
    asDbError(err);
  }
}

export async function updatePrice(
  ctx: RouteContext,
  id: string,
  body: UpdatePrice,
): Promise<Price> {
  await assertPriceAllowed(ctx, id);
  try {
    const rows = (await ctx.tx`
      update prices set
        effective_from = ${body.effectiveFrom ? new Date(body.effectiveFrom) : ctx.tx`effective_from`},
        effective_to = ${body.effectiveTo === undefined ? ctx.tx`effective_to` : body.effectiveTo ? new Date(body.effectiveTo) : null},
        unit_price = ${body.unitPrice ?? ctx.tx`unit_price`}
      where id = ${id}
      returning id, variant_id, price_level_id, location_id, unit_id, customer_level_id,
                effective_from, effective_to, unit_price, currency, archived_at
    `) as unknown as PriceRow[];
    if (!rows[0]) throw new NotFoundError(`price ${id} not found`);
    return toPrice(rows[0]);
  } catch (err) {
    asDbError(err);
  }
}

export async function archivePrice(ctx: RouteContext, id: string): Promise<Price> {
  await assertPriceAllowed(ctx, id);
  const rows = (await ctx.tx`
    update prices set archived_at = now() where id = ${id}
    returning id, variant_id, price_level_id, location_id, unit_id, customer_level_id,
              effective_from, effective_to, unit_price, currency, archived_at
  `) as unknown as PriceRow[];
  if (!rows[0]) throw new NotFoundError(`price ${id} not found`);
  return toPrice(rows[0]);
}

// =====================================================================
// Tax rates
// =====================================================================

type TaxRateRow = {
  id: string;
  tax_class_id: string;
  ppm: number;
  effective_from: string;
  effective_to: string | null;
};
const toTaxRate = (r: TaxRateRow): TaxRate => ({
  id: r.id,
  taxClassId: r.tax_class_id,
  ppm: num(r.ppm),
  effectiveFrom: isoReq(r.effective_from),
  effectiveTo: iso(r.effective_to),
});

export async function listTaxRates(ctx: RouteContext, taxClassId: string): Promise<TaxRate[]> {
  const rows = (await ctx.tx`
    select id, tax_class_id, ppm, effective_from, effective_to
    from tax_rates where tax_class_id = ${taxClassId} order by effective_from desc limit 1000
  `) as unknown as TaxRateRow[];
  return rows.map(toTaxRate);
}

export async function createTaxRate(ctx: RouteContext, body: CreateTaxRate): Promise<TaxRate> {
  try {
    const rows = (await ctx.tx`
      insert into tax_rates (tenant_id, tax_class_id, ppm, effective_from, effective_to)
      values (
        nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${body.taxClassId}, ${body.ppm},
        ${body.effectiveFrom ? new Date(body.effectiveFrom) : ctx.tx`now()`},
        ${body.effectiveTo ? new Date(body.effectiveTo) : null}
      )
      returning id, tax_class_id, ppm, effective_from, effective_to
    `) as unknown as TaxRateRow[];
    return toTaxRate(rows[0] as TaxRateRow);
  } catch (err) {
    asDbError(err);
  }
}

// =====================================================================
// Pricing / VAT settings (one row per tenant)
// =====================================================================

type SettingsRow = {
  pricing_mode: "inclusive" | "exclusive";
  cash_rounding_step: number;
  base_currency: string;
  vat_registered: boolean;
  vat_tin: string | null;
  default_tax_class_id: string | null;
};
const toSettings = (r: SettingsRow): PricingSettings => ({
  pricingMode: r.pricing_mode,
  cashRoundingStep: num(r.cash_rounding_step) as PricingSettings["cashRoundingStep"],
  baseCurrency: r.base_currency,
  vatRegistered: r.vat_registered,
  vatTin: r.vat_tin,
  defaultTaxClassId: r.default_tax_class_id,
});

/** Read the tenant's pricing settings, creating the default row if absent. */
export async function getPricingSettings(ctx: RouteContext): Promise<PricingSettings> {
  const rows = (await ctx.tx`
    select pricing_mode, cash_rounding_step, base_currency, vat_registered, vat_tin, default_tax_class_id
    from pricing_settings limit 1
  `) as unknown as SettingsRow[];
  if (rows[0]) return toSettings(rows[0]);
  const created = (await ctx.tx`
    insert into pricing_settings (tenant_id)
    values (nullif(current_setting('app.tenant_id', true), '')::uuid)
    on conflict (tenant_id) do update set updated_at = now()
    returning pricing_mode, cash_rounding_step, base_currency, vat_registered, vat_tin, default_tax_class_id
  `) as unknown as SettingsRow[];
  return toSettings(created[0] as SettingsRow);
}

export async function updatePricingSettings(
  ctx: RouteContext,
  body: UpdatePricingSettings,
): Promise<PricingSettings> {
  // Ensure the row exists first.
  const current = await getPricingSettings(ctx);
  const next: PricingSettings = {
    pricingMode: body.pricingMode ?? current.pricingMode,
    cashRoundingStep: body.cashRoundingStep ?? current.cashRoundingStep,
    baseCurrency: body.baseCurrency ?? current.baseCurrency,
    vatRegistered: body.vatRegistered ?? current.vatRegistered,
    // null clears the field; undefined leaves it unchanged.
    vatTin: body.vatTin === undefined ? current.vatTin : body.vatTin,
    defaultTaxClassId:
      body.defaultTaxClassId === undefined ? current.defaultTaxClassId : body.defaultTaxClassId,
  };
  // VAT-1: a VAT-registered tenant must have a 9-digit TIN.
  if (next.vatRegistered && !(next.vatTin && /^\d{9}$/.test(next.vatTin))) {
    throw new BadRequestError("A VAT-registered tenant needs a 9-digit TIN (VAT-1).", [
      { path: "vatTin", message: "A 9-digit TIN is required when VAT-registered." },
    ]);
  }
  try {
    const rows = (await ctx.tx`
      update pricing_settings set
        pricing_mode = ${next.pricingMode},
        cash_rounding_step = ${next.cashRoundingStep},
        base_currency = ${next.baseCurrency},
        vat_registered = ${next.vatRegistered},
        vat_tin = ${next.vatTin},
        default_tax_class_id = ${next.defaultTaxClassId},
        updated_at = now()
      where tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
      returning pricing_mode, cash_rounding_step, base_currency, vat_registered, vat_tin, default_tax_class_id
    `) as unknown as SettingsRow[];
    return toSettings(rows[0] as SettingsRow);
  } catch (err) {
    asDbError(err);
  }
}
