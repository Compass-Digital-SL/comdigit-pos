/**
 * The `catalog` module (T13) — categories, brands, tax classes, units and
 * conversions, products, variants, barcodes, pharmacy attributes, custom fields
 * and product images. Public surface only: its routes, the image-store seam and
 * a few service helpers other modules (pricing T14, stock T17) will build on.
 * Other modules import from here, never from `./service.js` internals.
 */
export { catalogRoutes } from "./routes.js";
export { getProduct, listProducts, resolveBarcode, searchProducts } from "./service.js";
export { type ImageStore, InMemoryImageStore, type StoredObject } from "./storage.js";
