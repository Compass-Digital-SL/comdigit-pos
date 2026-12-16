import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { type Cart, type CartContext, cartTotals, MrpExceededError } from "./cart.js";
import { money } from "./money.js";
import { QTY_SCALE, qtyMilli } from "./qty.js";
import { roundRatio } from "./rounding.js";
import type { TaxRate } from "./tax.js";

const rates: TaxRate[] = [
  { taxClassId: "standard", ppm: 180_000, effectiveFrom: 0, effectiveTo: null },
  { taxClassId: "exempt", ppm: 0, effectiveFrom: 0, effectiveTo: null },
];

const lineArb = fc.record({
  unitMinor: fc.integer({ min: 1, max: 1_000_000 }),
  qtyMilliN: fc.integer({ min: 1, max: 20_000 }),
  taxClassId: fc.constantFrom("standard", "exempt"),
  linePct: fc.option(fc.integer({ min: 0, max: 1_000_000 }), { nil: undefined }),
});

const cartArb = fc.record({
  lines: fc.array(lineArb, { minLength: 1, maxLength: 8 }),
  orderPct: fc.option(fc.integer({ min: 0, max: 1_000_000 }), { nil: undefined }),
  mode: fc.constantFrom<"inclusive" | "exclusive">("inclusive", "exclusive"),
});

function buildCart(spec: ReturnType<typeof cartArb.generate>["value"]): {
  cart: Cart;
  ctx: CartContext;
} {
  const cart: Cart = {
    currency: "LKR",
    ...(spec.orderPct !== undefined
      ? { orderDiscount: { kind: "percent" as const, ppm: spec.orderPct } }
      : {}),
    lines: spec.lines.map((l) => ({
      unitPrice: money(BigInt(l.unitMinor)),
      qty: qtyMilli(l.qtyMilliN),
      taxClassId: l.taxClassId,
      ...(l.linePct !== undefined
        ? { lineDiscount: { kind: "percent" as const, ppm: l.linePct } }
        : {}),
    })),
  };
  const ctx: CartContext = {
    pricingMode: spec.mode,
    taxRates: rates,
    at: 1_000,
    rounding: "half-up",
  };
  return { cart, ctx };
}

describe("cartTotals invariants (property)", () => {
  it("the grand total equals the sum of line gross amounts", () => {
    fc.assert(
      fc.property(cartArb, (spec) => {
        const { cart, ctx } = buildCart(spec);
        const t = cartTotals(cart, ctx);
        const sumGross = t.lines.reduce((acc, l) => acc + l.gross.minor, 0n);
        expect(sumGross).toBe(t.total.minor);
      }),
    );
  });

  it("net + tax = gross on every line, and in the totals", () => {
    fc.assert(
      fc.property(cartArb, (spec) => {
        const { cart, ctx } = buildCart(spec);
        const t = cartTotals(cart, ctx);
        for (const l of t.lines) expect(l.net.minor + l.tax.minor).toBe(l.gross.minor);
        expect(t.net.minor + t.taxTotal.minor).toBe(t.total.minor);
      }),
    );
  });

  it("the order discount allocation never loses or creates a cent", () => {
    fc.assert(
      fc.property(cartArb, (spec) => {
        const { cart, ctx } = buildCart(spec);
        const t = cartTotals(cart, ctx);
        const allocated = t.lines.reduce((acc, l) => acc + l.orderDiscountShare.minor, 0n);
        expect(allocated).toBe(t.orderDiscountTotal.minor);
      }),
    );
  });

  it("cash rounding adjustment is exactly payable - total", () => {
    fc.assert(
      fc.property(cartArb, (spec) => {
        const { cart, ctx } = buildCart(spec);
        const t = cartTotals(cart, { ...ctx, cashRoundingStep: 100 });
        expect(t.cashRounding.minor).toBe(t.payable.minor - t.total.minor);
      }),
    );
  });
});

describe("MRP cap (property)", () => {
  it("setting each line's MRP to its own computed unit gross never throws (boundary)", () => {
    fc.assert(
      fc.property(cartArb, (spec) => {
        const { cart, ctx } = buildCart(spec);
        const base = cartTotals(cart, ctx);
        const capped: Cart = {
          ...cart,
          lines: cart.lines.map((line, i) => {
            const gross = base.lines[i]?.gross.minor ?? 0n;
            const unit = roundRatio(gross * QTY_SCALE, line.qty.milli, "half-up");
            return { ...line, mrp: money(unit) };
          }),
        };
        expect(() => cartTotals(capped, ctx)).not.toThrow();
      }),
    );
  });

  it("an MRP one minor unit below the computed unit gross throws", () => {
    fc.assert(
      fc.property(cartArb, (spec) => {
        const { cart, ctx } = buildCart(spec);
        const base = cartTotals(cart, ctx);
        // Pick the first line whose unit gross is > 0 so the -1 cap is violable.
        const idx = cart.lines.findIndex((line, i) => {
          const gross = base.lines[i]?.gross.minor ?? 0n;
          return roundRatio(gross * QTY_SCALE, line.qty.milli, "half-up") > 0n;
        });
        fc.pre(idx >= 0);
        const target = cart.lines[idx];
        if (!target) return;
        const gross = base.lines[idx]?.gross.minor ?? 0n;
        const unit = roundRatio(gross * QTY_SCALE, target.qty.milli, "half-up");
        const capped: Cart = {
          ...cart,
          lines: cart.lines.map((line, i) =>
            i === idx ? { ...line, mrp: money(unit - 1n) } : line,
          ),
        };
        expect(() => cartTotals(capped, ctx)).toThrow(MrpExceededError);
      }),
    );
  });
});
