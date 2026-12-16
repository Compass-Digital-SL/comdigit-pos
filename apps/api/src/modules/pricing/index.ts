/**
 * The `pricing` module (T14) — price levels, the price list, tax rates and the
 * tenant pricing/VAT settings: the inputs the shared `@comdigit/core` pricing
 * engine reads. Public surface only: its routes and a few service helpers later
 * modules (POS sale ingestion T23, reporting T35) build on. Other modules import
 * from here, never from `./service.js` internals.
 */
export { pricingRoutes } from "./routes.js";
export {
  getPricingSettings,
  listPrices,
  listTaxRates,
} from "./service.js";
