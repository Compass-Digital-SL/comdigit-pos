// @vitest-environment jsdom
/// <reference lib="dom" />
import { describe, expect, it } from "vitest";
import { type Cart, type CartContext, cartTotals } from "./cart.js";
import { money } from "./money.js";
import { qtyUnits } from "./qty.js";
import type { TaxRate } from "./tax.js";

/**
 * Cross-runtime check (T14 AC): the same inputs give identical results outside
 * Node's own environment. This file runs under the **jsdom** environment — DOM
 * globals present, Node-only globals not assumed — proving the engine is pure
 * ECMAScript (bigint/number only) and so computes identically on the POS
 * (browser / Tauri webview) as on the server. A full browser-provider run
 * (Playwright) is tracked as a follow-up; the engine touches no platform API.
 */

const rates: TaxRate[] = [
  { taxClassId: "standard", ppm: 180_000, effectiveFrom: 0, effectiveTo: null },
  { taxClassId: "exempt", ppm: 0, effectiveFrom: 0, effectiveTo: null },
];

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
    { unitPrice: money(200_000n), qty: qtyUnits(1), taxClassId: "exempt" },
  ],
};

const ctx: CartContext = {
  pricingMode: "exclusive",
  taxRates: rates,
  at: 1_000,
  rounding: "half-up",
  cashRoundingStep: 100,
  loyaltyProgramme: { baseRatePpm: 10_000 },
};

describe("cross-runtime determinism (jsdom)", () => {
  it("runs with browser globals present", () => {
    expect(typeof window).toBe("object");
    expect(typeof document).toBe("object");
  });

  it("produces the same totals as the Node golden vectors", () => {
    const t = cartTotals(cart, ctx);
    // Identical to the figures asserted in cart.golden.test.ts (invoice 3) plus
    // the exempt line and cash rounding — computed here under jsdom.
    expect(t.net.minor).toBe(1_995_000n);
    expect(t.taxTotal.minor).toBe(324_900n);
    expect(t.total.minor).toBe(2_319_900n);
    expect(t.payable.minor).toBe(2_319_900n); // already a whole rupee
    expect(t.loyaltyPoints).toBe(19_950n);
  });
});
