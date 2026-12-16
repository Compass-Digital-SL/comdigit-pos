import { describe, expect, it } from "vitest";
import { type Cart, type CartContext, cartTotals, MrpExceededError } from "./cart.js";
import type { DiscountCeiling } from "./discount.js";
import type { LoyaltyProgramme } from "./loyalty.js";
import { money } from "./money.js";
import { qtyUnits } from "./qty.js";
import type { TaxRate } from "./tax.js";

const vat18: TaxRate = {
  taxClassId: "standard",
  ppm: 180_000,
  effectiveFrom: 0,
  effectiveTo: null,
};
const programme: LoyaltyProgramme = { baseRatePpm: 10_000 };
const ceiling: DiscountCeiling = { maxLinePpm: 150_000, maxOrderPpm: 50_000 };

const baseCtx: CartContext = {
  pricingMode: "exclusive",
  taxRates: [vat18],
  at: 1_000,
  rounding: "half-up",
};

describe("cartTotals — exclusive VAT with discounts, cash rounding, loyalty", () => {
  const cart: Cart = {
    currency: "LKR",
    orderDiscount: { kind: "percent", ppm: 50_000 }, // 5%
    lines: [
      { lineId: "a", unitPrice: money(10_000n), qty: qtyUnits(1), taxClassId: "standard" },
      {
        lineId: "b",
        unitPrice: money(5_000n),
        qty: qtyUnits(2),
        taxClassId: "standard",
        lineDiscount: { kind: "percent", ppm: 100_000 }, // 10%
      },
    ],
  };

  it("computes the documented totals", () => {
    const t = cartTotals(cart, {
      ...baseCtx,
      cashRoundingStep: 100,
      discountCeiling: ceiling,
      loyaltyProgramme: programme,
    });
    expect(t.subtotal.minor).toBe(20_000n);
    expect(t.lineDiscountTotal.minor).toBe(1_000n);
    expect(t.orderDiscountTotal.minor).toBe(950n);
    expect(t.net.minor).toBe(18_050n);
    expect(t.taxTotal.minor).toBe(3_249n);
    expect(t.total.minor).toBe(21_299n);
    expect(t.cashRounding.minor).toBe(1n); // 21299 -> 21300
    expect(t.payable.minor).toBe(21_300n);
    expect(t.loyaltyPoints).toBe(180n);
    expect(t.requiresOverride).toBe(false);
  });

  it("the tax summary groups by rate and sums lines", () => {
    const t = cartTotals(cart, baseCtx);
    expect(t.taxSummary).toHaveLength(1);
    expect(t.taxSummary[0]?.ppm).toBe(180_000);
    expect(t.taxSummary[0]?.net.minor).toBe(18_050n);
    expect(t.taxSummary[0]?.tax.minor).toBe(3_249n);
  });

  it("the line total equals the sum of its parts", () => {
    const t = cartTotals(cart, baseCtx);
    for (const line of t.lines) {
      expect(line.gross.minor).toBe(line.net.minor + line.tax.minor);
    }
    const sumGross = t.lines.reduce((acc, l) => acc + l.gross.minor, 0n);
    expect(sumGross).toBe(t.total.minor);
  });
});

describe("cartTotals — inclusive pricing", () => {
  it("extracts tax from a tax-inclusive shelf price", () => {
    const cart: Cart = {
      currency: "LKR",
      lines: [{ unitPrice: money(11_800n), qty: qtyUnits(1), taxClassId: "standard" }],
    };
    const t = cartTotals(cart, { ...baseCtx, pricingMode: "inclusive" });
    expect(t.net.minor).toBe(10_000n);
    expect(t.taxTotal.minor).toBe(1_800n);
    expect(t.total.minor).toBe(11_800n);
  });
});

describe("cartTotals — mixed exempt and standard", () => {
  it("keeps exempt lines tax-free and summarises both rates", () => {
    const cart: Cart = {
      currency: "LKR",
      lines: [
        { unitPrice: money(10_000n), qty: qtyUnits(1), taxClassId: "standard" },
        { unitPrice: money(5_000n), qty: qtyUnits(1), taxClassId: "exempt" },
      ],
    };
    const rates: TaxRate[] = [
      vat18,
      { taxClassId: "exempt", ppm: 0, effectiveFrom: 0, effectiveTo: null },
    ];
    const t = cartTotals(cart, { ...baseCtx, taxRates: rates });
    expect(t.taxTotal.minor).toBe(1_800n);
    expect(t.taxSummary.map((r) => r.ppm)).toEqual([0, 180_000]);
    expect(t.total.minor).toBe(16_800n);
  });

  it("treats an untaxed line (no tax class) as exempt", () => {
    const cart: Cart = {
      currency: "LKR",
      lines: [{ unitPrice: money(5_000n), qty: qtyUnits(1) }],
    };
    const t = cartTotals(cart, baseCtx);
    expect(t.taxTotal.minor).toBe(0n);
    expect(t.total.minor).toBe(5_000n);
  });
});

describe("cartTotals — requires_override", () => {
  it("flags a line discount over the ceiling", () => {
    const cart: Cart = {
      currency: "LKR",
      lines: [
        {
          unitPrice: money(1_000n),
          qty: qtyUnits(1),
          taxClassId: "standard",
          lineDiscount: { kind: "percent", ppm: 200_000 }, // 20% > 15%
        },
      ],
    };
    const t = cartTotals(cart, { ...baseCtx, discountCeiling: ceiling });
    expect(t.requiresOverride).toBe(true);
    expect(t.lines[0]?.requiresOverride).toBe(true);
  });

  it("flags an order discount over the order ceiling", () => {
    const cart: Cart = {
      currency: "LKR",
      orderDiscount: { kind: "percent", ppm: 100_000 }, // 10% > 5%
      lines: [{ unitPrice: money(1_000n), qty: qtyUnits(1), taxClassId: "standard" }],
    };
    const t = cartTotals(cart, { ...baseCtx, discountCeiling: ceiling });
    expect(t.requiresOverride).toBe(true);
  });

  it("does not flag when no ceiling is supplied", () => {
    const cart: Cart = {
      currency: "LKR",
      lines: [
        {
          unitPrice: money(1_000n),
          qty: qtyUnits(1),
          lineDiscount: { kind: "percent", ppm: 900_000 },
        },
      ],
    };
    expect(cartTotals(cart, baseCtx).requiresOverride).toBe(false);
  });
});

describe("cartTotals — MRP cap (PH-2)", () => {
  it("passes when the final unit price is at or below MRP", () => {
    const cart: Cart = {
      currency: "LKR",
      lines: [
        { unitPrice: money(10_000n), qty: qtyUnits(1), taxClassId: "exempt", mrp: money(10_000n) },
      ],
    };
    const rates: TaxRate[] = [
      { taxClassId: "exempt", ppm: 0, effectiveFrom: 0, effectiveTo: null },
    ];
    expect(() => cartTotals(cart, { ...baseCtx, taxRates: rates })).not.toThrow();
  });

  it("throws a hard error when tax pushes the unit price over MRP", () => {
    const cart: Cart = {
      currency: "LKR",
      lines: [
        {
          lineId: "rx",
          unitPrice: money(10_000n),
          qty: qtyUnits(1),
          taxClassId: "standard",
          mrp: money(11_000n),
        },
      ],
    };
    // 10000 + 18% = 11800 > MRP 11000
    expect(() => cartTotals(cart, baseCtx)).toThrow(MrpExceededError);
  });

  it("the MRP error carries the line and amounts", () => {
    const cart: Cart = {
      currency: "LKR",
      lines: [
        {
          lineId: "rx",
          unitPrice: money(12_000n),
          qty: qtyUnits(1),
          taxClassId: "exempt",
          mrp: money(11_000n),
        },
      ],
    };
    const rates: TaxRate[] = [
      { taxClassId: "exempt", ppm: 0, effectiveFrom: 0, effectiveTo: null },
    ];
    try {
      cartTotals(cart, { ...baseCtx, taxRates: rates });
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(MrpExceededError);
      const err = e as MrpExceededError;
      expect(err.code).toBe("mrp_exceeded");
      expect(err.lineId).toBe("rx");
      expect(err.mrp.minor).toBe(11_000n);
      expect(err.finalUnitPrice.minor).toBe(12_000n);
    }
  });
});

describe("cartTotals — guards", () => {
  it("rejects a line in a different currency", () => {
    const cart: Cart = {
      currency: "LKR",
      lines: [{ unitPrice: money(100n, "USD"), qty: qtyUnits(1) }],
    };
    expect(() => cartTotals(cart, baseCtx)).toThrow(TypeError);
  });

  it("prices an empty cart to zero", () => {
    const t = cartTotals({ currency: "LKR", lines: [] }, baseCtx);
    expect(t.total.minor).toBe(0n);
    expect(t.payable.minor).toBe(0n);
    expect(t.loyaltyPoints).toBe(0n);
  });
});
