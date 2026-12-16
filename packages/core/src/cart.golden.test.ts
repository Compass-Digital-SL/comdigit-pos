import { describe, expect, it } from "vitest";
import { type Cart, type CartContext, cartTotals } from "./cart.js";
import { money } from "./money.js";
import { qtyUnits } from "./qty.js";
import type { TaxRate } from "./tax.js";

/**
 * Golden VAT invoices, each total hand-calculated against the gazette format
 * (regulatory VAT-3). These lock the engine's arithmetic: if a number here
 * changes, a human must re-check it against the hand calculation in the comment.
 */

const rates: TaxRate[] = [
  { taxClassId: "standard", ppm: 180_000, effectiveFrom: 0, effectiveTo: null },
  { taxClassId: "exempt", ppm: 0, effectiveFrom: 0, effectiveTo: null },
];

const ctx = (mode: "inclusive" | "exclusive"): CartContext => ({
  pricingMode: mode,
  taxRates: rates,
  at: 1_000,
  rounding: "half-up",
});

describe("golden invoice 1 — 18% exclusive, mixed exempt", () => {
  // 2 × widget @ 1500.00 net  = 3000.00 net, VAT 540.00, gross 3540.00
  // 1 × book (exempt) @ 2000.00 = 2000.00
  // Net 5000.00  VAT 540.00  Total 5540.00
  const cart: Cart = {
    currency: "LKR",
    lines: [
      { unitPrice: money(150_000n), qty: qtyUnits(2), taxClassId: "standard" },
      { unitPrice: money(200_000n), qty: qtyUnits(1), taxClassId: "exempt" },
    ],
  };

  it("matches the hand calculation", () => {
    const t = cartTotals(cart, ctx("exclusive"));
    expect(t.net.minor).toBe(500_000n);
    expect(t.taxTotal.minor).toBe(54_000n);
    expect(t.total.minor).toBe(554_000n);
    expect(t.taxSummary).toEqual([
      { ppm: 0, net: money(200_000n), tax: money(0n), gross: money(200_000n) },
      { ppm: 180_000, net: money(300_000n), tax: money(54_000n), gross: money(354_000n) },
    ]);
  });
});

describe("golden invoice 2 — 18% inclusive", () => {
  // 3 × item @ 1180.00 gross = 3540.00 gross
  // Net 3000.00  VAT 540.00  Total 3540.00
  const cart: Cart = {
    currency: "LKR",
    lines: [{ unitPrice: money(118_000n), qty: qtyUnits(3), taxClassId: "standard" }],
  };

  it("matches the hand calculation", () => {
    const t = cartTotals(cart, ctx("inclusive"));
    expect(t.net.minor).toBe(300_000n);
    expect(t.taxTotal.minor).toBe(54_000n);
    expect(t.total.minor).toBe(354_000n);
  });
});

describe("golden invoice 3 — line + order discount, 18% exclusive", () => {
  // Line 1: 1 × 10000.00 net
  // Line 2: 2 × 5000.00 = 10000.00, less 10% line discount = 9000.00
  // Subtotal after line discounts = 19000.00; 5% order discount = 950.00
  //   allocated 500.00 / 450.00 -> taxable 9500.00 / 8550.00
  // VAT: 1710.00 + 1539.00 = 3249.00; Total 18050.00 + 3249.00 = 21299.00
  const cart: Cart = {
    currency: "LKR",
    orderDiscount: { kind: "percent", ppm: 50_000 },
    lines: [
      { unitPrice: money(1_000_000n), qty: qtyUnits(1), taxClassId: "standard" },
      {
        unitPrice: money(500_000n),
        qty: qtyUnits(2),
        taxClassId: "standard",
        lineDiscount: { kind: "percent", ppm: 100_000 },
      },
    ],
  };

  it("matches the hand calculation", () => {
    const t = cartTotals(cart, ctx("exclusive"));
    expect(t.lineDiscountTotal.minor).toBe(100_000n);
    expect(t.orderDiscountTotal.minor).toBe(95_000n);
    expect(t.net.minor).toBe(1_805_000n);
    expect(t.taxTotal.minor).toBe(324_900n);
    expect(t.total.minor).toBe(2_129_900n);
  });
});
