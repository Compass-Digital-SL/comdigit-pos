/**
 * @comdigit/core
 * Pure TS domain logic: money, tax, pricing, discounts, loyalty, numbering, barcodes.
 *
 * Scaffold placeholder (T02). Real implementation arrives in a later task.
 */
export const packageName = "@comdigit/core";

export function describe(): string {
  return packageName;
}

export * from "./barcode.js";
export * from "./discount.js";
export * from "./image.js";
export * from "./serial.js";
export * from "./stock.js";
export * from "./tenancy.js";
export * from "./units.js";
