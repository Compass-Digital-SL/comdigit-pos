import { describe, expect, it } from "vitest";
import type { DiscountCeiling } from "./discount.js";
import {
  allocateOrderDiscount,
  applyDiscount,
  discountAmount,
  discountRequiresOverride,
  effectiveDiscountPpm,
  orderDiscountAmount,
} from "./discounts.js";
import { money, sum } from "./money.js";

describe("discountAmount", () => {
  it("computes a percentage discount", () => {
    expect(discountAmount(money(1000n), { kind: "percent", ppm: 100_000 }, "half-up").minor).toBe(
      100n,
    );
  });

  it("caps a percentage over 100% at the base", () => {
    expect(discountAmount(money(1000n), { kind: "percent", ppm: 2_000_000 }, "half-up").minor).toBe(
      1000n,
    );
  });

  it("computes a fixed-amount discount, capped at the base", () => {
    expect(
      discountAmount(money(1000n), { kind: "amount", amount: money(300n) }, "half-up").minor,
    ).toBe(300n);
    expect(
      discountAmount(money(200n), { kind: "amount", amount: money(300n) }, "half-up").minor,
    ).toBe(200n);
  });

  it("rejects invalid discounts", () => {
    expect(() => discountAmount(money(1n), { kind: "percent", ppm: -1 }, "half-up")).toThrow(
      RangeError,
    );
    expect(() =>
      discountAmount(money(1n), { kind: "amount", amount: money(-1n) }, "half-up"),
    ).toThrow(RangeError);
    expect(() =>
      discountAmount(money(1n, "LKR"), { kind: "amount", amount: money(1n, "USD") }, "half-up"),
    ).toThrow(TypeError);
  });

  it("applyDiscount subtracts the discount", () => {
    expect(applyDiscount(money(1000n), { kind: "percent", ppm: 100_000 }, "half-up").minor).toBe(
      900n,
    );
  });

  it("orderDiscountAmount is discountAmount on the subtotal", () => {
    expect(
      orderDiscountAmount(money(1000n), { kind: "percent", ppm: 50_000 }, "half-up").minor,
    ).toBe(50n);
  });
});

describe("effectiveDiscountPpm", () => {
  it("returns a percentage directly", () => {
    expect(effectiveDiscountPpm(money(1000n), { kind: "percent", ppm: 120_000 }, "half-up")).toBe(
      120_000,
    );
  });

  it("expresses a fixed amount as ppm of base", () => {
    // 100 off 1000 = 10% = 100000 ppm
    expect(
      effectiveDiscountPpm(money(1000n), { kind: "amount", amount: money(100n) }, "half-up"),
    ).toBe(100_000);
  });

  it("returns 0 for a zero base", () => {
    expect(
      effectiveDiscountPpm(money(0n), { kind: "amount", amount: money(100n) }, "half-up"),
    ).toBe(0);
  });
});

describe("discountRequiresOverride", () => {
  const ceiling: DiscountCeiling = { maxLinePpm: 100_000, maxOrderPpm: 50_000 };

  it("flags a line discount above the line ceiling", () => {
    expect(
      discountRequiresOverride(
        money(1000n),
        { kind: "percent", ppm: 150_000 },
        "line",
        ceiling,
        "half-up",
      ),
    ).toBe(true);
    expect(
      discountRequiresOverride(
        money(1000n),
        { kind: "percent", ppm: 80_000 },
        "line",
        ceiling,
        "half-up",
      ),
    ).toBe(false);
  });

  it("uses the order ceiling for an order discount", () => {
    expect(
      discountRequiresOverride(
        money(1000n),
        { kind: "percent", ppm: 80_000 },
        "order",
        ceiling,
        "half-up",
      ),
    ).toBe(true);
  });
});

describe("allocateOrderDiscount", () => {
  it("allocates pro-rata by line base with no cent lost", () => {
    const shares = allocateOrderDiscount(money(100n), [money(300n), money(100n)]);
    expect(shares.map((s) => s.minor)).toEqual([75n, 25n]);
    expect(sum(shares).minor).toBe(100n);
  });

  it("caps the discount at the sum of bases", () => {
    const shares = allocateOrderDiscount(money(1000n), [money(300n), money(100n)]);
    expect(sum(shares).minor).toBe(400n);
  });

  it("treats negative bases as zero weight", () => {
    const shares = allocateOrderDiscount(money(50n), [money(-10n), money(100n)]);
    expect(shares.map((s) => s.minor)).toEqual([0n, 50n]);
  });

  it("returns empty for no lines", () => {
    expect(allocateOrderDiscount(money(50n), [])).toEqual([]);
  });
});
