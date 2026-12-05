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

export * from "./discount.js";
export * from "./tenancy.js";
