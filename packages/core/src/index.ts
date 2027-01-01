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
export * from "./cart.js";
export * from "./csv.js";
export * from "./discount.js";
export * from "./discounts.js";
// T18 — FEFO batch allocation, expiry and batch MRP ceiling (pure).
export * from "./fefo.js";
export * from "./image.js";
// T16 — import/export framework (pure parsing, mapping and validation).
export * from "./import.js";
// T17 — inventory ledger cost, oversell and serial/IMEI validation.
export * from "./inventory.js";
export * from "./loyalty.js";
// T14 — pricing, tax, MRP, discount and loyalty-earn engine.
export * from "./money.js";
// T24 — refund / return / reversal arithmetic (return limits + refund proration).
export * from "./payments/refund.js";
// T23 — payment tenders, change/cash-rounding settlement, card safeguards and the
// PaymentTerminal adapter (standalone implementation).
export * from "./payments/tender.js";
export * from "./payments/terminal.js";
export * from "./pricing.js";
export * from "./qty.js";
export * from "./rates.js";
export * from "./rounding.js";
// T25 — shift cash ledger maths, X/Z report figures and card settlement matching.
export * from "./shifts/cash.js";
export * from "./shifts/report.js";
export * from "./shifts/settlement.js";
// T19 — stock-take variance and multi-counter merge (pure).
export * from "./stock-count.js";
// T20 — pure sync-protocol logic: batch ordering, gap window, cursor, dedup keys.
export * from "./sync.js";
export * from "./tax.js";
export * from "./tenancy.js";
// T19 — transfer in-transit balance and receipt arithmetic (pure).
export * from "./transfer.js";
export * from "./units.js";
