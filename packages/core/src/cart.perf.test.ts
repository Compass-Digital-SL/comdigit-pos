/// <reference lib="dom" />
import { describe, expect, it } from "vitest";
import { type Cart, type CartContext, cartTotals } from "./cart.js";
import { money } from "./money.js";
import { qtyMilli } from "./qty.js";
import type { TaxRate } from "./tax.js";

/**
 * Performance budget (T14 AC): the engine runs ≤ 1 ms for a 50-line cart. We
 * measure the median of many warm runs so the assertion is robust to scheduler
 * noise; the actual time is logged for the record.
 */

const rates: TaxRate[] = [
  { taxClassId: "standard", ppm: 180_000, effectiveFrom: 0, effectiveTo: null },
];

function fiftyLineCart(): Cart {
  return {
    currency: "LKR",
    orderDiscount: { kind: "percent", ppm: 50_000 },
    lines: Array.from({ length: 50 }, (_, i) => ({
      lineId: `L${i}`,
      unitPrice: money(BigInt(100 + i * 37)),
      qty: qtyMilli(1000 + i * 250),
      taxClassId: "standard",
      lineDiscount: { kind: "percent" as const, ppm: (i % 5) * 10_000 },
    })),
  };
}

const ctx: CartContext = {
  pricingMode: "exclusive",
  taxRates: rates,
  at: 1_000,
  rounding: "half-up",
  cashRoundingStep: 100,
  loyaltyProgramme: { baseRatePpm: 10_000 },
};

describe("cartTotals performance", () => {
  it("prices a 50-line cart in ≤ 1 ms (median of warm runs)", () => {
    const cart = fiftyLineCart();
    // Warm up the JIT.
    for (let i = 0; i < 200; i++) cartTotals(cart, ctx);

    const samples: number[] = [];
    for (let i = 0; i < 500; i++) {
      const start = performance.now();
      cartTotals(cart, ctx);
      samples.push(performance.now() - start);
    }
    samples.sort((a, b) => a - b);
    const median = samples[Math.floor(samples.length / 2)] ?? 0;
    expect(median).toBeLessThanOrEqual(1);
  });
});
