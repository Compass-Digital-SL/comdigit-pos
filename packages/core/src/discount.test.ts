import { describe, expect, it } from "vitest";
import { ceilingFor, discountExceedsLimit } from "./discount.js";

const limits = { maxLinePpm: 50_000, maxOrderPpm: 25_000 }; // 5% line, 2.5% order

describe("discountExceedsLimit", () => {
  it("allows a discount at or below the ceiling", () => {
    expect(discountExceedsLimit({ scope: "line", requestedPpm: 50_000 }, limits)).toBe(false);
    expect(discountExceedsLimit({ scope: "line", requestedPpm: 10_000 }, limits)).toBe(false);
  });

  it("requires an override above the ceiling", () => {
    expect(discountExceedsLimit({ scope: "line", requestedPpm: 50_001 }, limits)).toBe(true);
    expect(discountExceedsLimit({ scope: "order", requestedPpm: 30_000 }, limits)).toBe(true);
  });

  it("uses the scope-specific ceiling", () => {
    expect(ceilingFor(limits, "line")).toBe(50_000);
    expect(ceilingFor(limits, "order")).toBe(25_000);
    // 30_000 is fine for a line but over the order ceiling.
    expect(discountExceedsLimit({ scope: "line", requestedPpm: 30_000 }, limits)).toBe(false);
    expect(discountExceedsLimit({ scope: "order", requestedPpm: 30_000 }, limits)).toBe(true);
  });

  it("treats invalid requests as exceeding", () => {
    expect(discountExceedsLimit({ scope: "line", requestedPpm: -1 }, limits)).toBe(true);
    expect(discountExceedsLimit({ scope: "line", requestedPpm: Number.NaN }, limits)).toBe(true);
  });

  it("property: exceeds ⇔ requested > ceiling for finite non-negative requests", () => {
    const scopes: Array<"line" | "order"> = ["line", "order"];
    for (let i = 0; i < 2000; i++) {
      const requestedPpm = Math.floor(Math.random() * 1_000_001); // 0..1_000_000
      const scope = scopes[i % 2] as "line" | "order";
      const expected = requestedPpm > ceilingFor(limits, scope);
      expect(discountExceedsLimit({ scope, requestedPpm }, limits)).toBe(expected);
    }
  });
});
