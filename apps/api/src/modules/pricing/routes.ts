import {
  CreatePrice,
  CreatePriceLevel,
  CreateTaxRate,
  ListPriceLevelsResponse,
  ListPricesQuery,
  ListPricesResponse,
  ListTaxRatesQuery,
  ListTaxRatesResponse,
  PriceLevelResponse,
  PriceResponse,
  PricingSettingsResponse,
  ResourceParams,
  TaxRateResponse,
  UpdatePrice,
  UpdatePriceLevel,
  UpdatePricingSettings,
} from "@comdigit/contracts";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";
import * as svc from "./service.js";

/**
 * The `pricing` module's routes (T14): price levels, the price list, tax rates
 * and the tenant pricing/VAT settings. Pricing sits in the always-on catalogue
 * surface, so there is no module guard here; reads require `catalog.read`, writes
 * `catalog.manage` (T09 enforces). Scope dimensions are gated inside the service
 * by the enabled modules (price-levels, multi-location, units-conversion). The
 * calculation engine is `@comdigit/core`.
 */

const READ = { module: "catalog", permission: "catalog.read", rateClass: "read" } as const;
const WRITE = { module: "catalog", permission: "catalog.manage", rateClass: "write" } as const;

const routes: AnyRouteDef[] = [
  // --- Price levels --------------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/pricing/price-levels",
    ...READ,
    summary: "List price levels.",
    schema: { response: ListPriceLevelsResponse },
    handler: async (ctx) => ({ priceLevels: await svc.listPriceLevels(ctx) }),
  }),
  defineRoute({
    method: "GET",
    url: "/pricing/price-levels/:id",
    ...READ,
    summary: "Get a price level.",
    schema: { params: ResourceParams, response: PriceLevelResponse },
    handler: async (ctx, i) => ({ priceLevel: await svc.getPriceLevel(ctx, i.params.id) }),
  }),
  defineRoute({
    method: "POST",
    url: "/pricing/price-levels",
    ...WRITE,
    summary: "Create a price level.",
    schema: { body: CreatePriceLevel, response: PriceLevelResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { priceLevel: await svc.createPriceLevel(ctx, i.body) };
    },
  }),
  defineRoute({
    method: "PATCH",
    url: "/pricing/price-levels/:id",
    ...WRITE,
    summary: "Update a price level.",
    schema: { params: ResourceParams, body: UpdatePriceLevel, response: PriceLevelResponse },
    handler: async (ctx, i) => ({
      priceLevel: await svc.updatePriceLevel(ctx, i.params.id, i.body),
    }),
  }),
  defineRoute({
    method: "POST",
    url: "/pricing/price-levels/:id/archive",
    ...WRITE,
    summary: "Archive a price level.",
    schema: { params: ResourceParams, response: PriceLevelResponse },
    handler: async (ctx, i) => ({ priceLevel: await svc.archivePriceLevel(ctx, i.params.id) }),
  }),

  // --- Prices --------------------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/pricing/prices",
    ...READ,
    summary: "List prices for a variant.",
    schema: { query: ListPricesQuery, response: ListPricesResponse },
    handler: async (ctx, i) => ({ prices: await svc.listPrices(ctx, i.query.variantId) }),
  }),
  defineRoute({
    method: "POST",
    url: "/pricing/prices",
    ...WRITE,
    summary: "Create a price.",
    schema: { body: CreatePrice, response: PriceResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { price: await svc.createPrice(ctx, i.body) };
    },
  }),
  defineRoute({
    method: "PATCH",
    url: "/pricing/prices/:id",
    ...WRITE,
    summary: "Update a price.",
    schema: { params: ResourceParams, body: UpdatePrice, response: PriceResponse },
    handler: async (ctx, i) => ({ price: await svc.updatePrice(ctx, i.params.id, i.body) }),
  }),
  defineRoute({
    method: "POST",
    url: "/pricing/prices/:id/archive",
    ...WRITE,
    summary: "Archive a price.",
    schema: { params: ResourceParams, response: PriceResponse },
    handler: async (ctx, i) => ({ price: await svc.archivePrice(ctx, i.params.id) }),
  }),

  // --- Tax rates -----------------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/pricing/tax-rates",
    ...READ,
    summary: "List tax rates for a tax class.",
    schema: { query: ListTaxRatesQuery, response: ListTaxRatesResponse },
    handler: async (ctx, i) => ({ taxRates: await svc.listTaxRates(ctx, i.query.taxClassId) }),
  }),
  defineRoute({
    method: "POST",
    url: "/pricing/tax-rates",
    ...WRITE,
    summary: "Create a tax rate.",
    schema: { body: CreateTaxRate, response: TaxRateResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { taxRate: await svc.createTaxRate(ctx, i.body) };
    },
  }),

  // --- Pricing / VAT settings ---------------------------------------------
  defineRoute({
    method: "GET",
    url: "/pricing/settings",
    ...READ,
    summary: "Get the tenant pricing and VAT settings.",
    schema: { response: PricingSettingsResponse },
    handler: async (ctx) => ({ settings: await svc.getPricingSettings(ctx) }),
  }),
  defineRoute({
    method: "PATCH",
    url: "/pricing/settings",
    ...WRITE,
    summary: "Update the tenant pricing and VAT settings.",
    schema: { body: UpdatePricingSettings, response: PricingSettingsResponse },
    handler: async (ctx, i) => ({ settings: await svc.updatePricingSettings(ctx, i.body) }),
  }),
];

export const pricingRoutes: AnyRouteDef[] = routes;
