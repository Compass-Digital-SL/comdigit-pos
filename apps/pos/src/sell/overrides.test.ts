import type { Money } from "@comdigit/core";
import { describe, expect, it } from "vitest";
import {
  actionNeedsOverride,
  buildOverridePayload,
  discountNeedsOverride,
  grantFromPayload,
  type Operator,
} from "./overrides.js";

function operator(perms: string[], maxLinePpm = 100000, maxOrderPpm = 50000): Operator {
  return {
    staffId: "cashier-1",
    permissions: new Set(perms),
    discountCeiling: { maxLinePpm, maxOrderPpm },
  };
}

const base: Money = { minor: 10000n, currency: "LKR" };

describe("actionNeedsOverride", () => {
  it("is false when the operator holds the permission", () => {
    expect(actionNeedsOverride(operator(["price.override"]), "price.override")).toBe(false);
  });
  it("is true when the operator lacks it", () => {
    expect(actionNeedsOverride(operator([]), "sales.void_line")).toBe(true);
  });
  it("is false for an ungated action", () => {
    expect(actionNeedsOverride(operator([]), undefined)).toBe(false);
  });
});

describe("discountNeedsOverride", () => {
  it("requires override without the base discount permission", () => {
    const op = operator([]); // no discount.line
    expect(discountNeedsOverride(op, base, { kind: "percent", ppm: 10000 }, "line")).toBe(true);
  });

  it("allows a discount at or below the role ceiling", () => {
    const op = operator(["discount.line"], 100000); // 10%
    expect(discountNeedsOverride(op, base, { kind: "percent", ppm: 100000 }, "line")).toBe(false);
  });

  it("requires override above the ceiling", () => {
    const op = operator(["discount.line"], 100000); // 10%
    expect(discountNeedsOverride(op, base, { kind: "percent", ppm: 150000 }, "line")).toBe(true);
  });

  it("evaluates a fixed amount against the ceiling", () => {
    const op = operator(["discount.order"], 100000, 50000); // order ceiling 5%
    // 1000 off 10000 = 10% > 5% → override.
    expect(
      discountNeedsOverride(
        op,
        base,
        { kind: "amount", amount: { minor: 1000n, currency: "LKR" } },
        "order",
      ),
    ).toBe(true);
  });
});

describe("override payload and grant", () => {
  it("builds a payload and derives the line grant", () => {
    const payload = buildOverridePayload({
      action: "discount.line",
      operatorId: "cashier-1",
      authorisedBy: "manager-9",
      at: "2026-12-30T09:00:00.000Z",
      lineId: "L1",
      context: { ppm: 150000 },
    });
    expect(payload.action).toBe("discount.line");
    expect(grantFromPayload(payload)).toEqual({
      action: "discount.line",
      authorisedBy: "manager-9",
      at: "2026-12-30T09:00:00.000Z",
    });
  });
});
