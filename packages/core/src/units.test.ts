import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { validateUnitConversions } from "./units.js";

describe("validateUnitConversions", () => {
  it("accepts a valid DAG of conversions", () => {
    const result = validateUnitConversions([
      { fromUnit: "box", toUnit: "piece", factorMilli: 12_000 },
      { fromUnit: "kg", toUnit: "g", factorMilli: 1_000_000 },
      { fromUnit: "case", toUnit: "box", factorMilli: 6_000 },
    ]);
    expect(result.ok).toBe(true);
  });

  it("rejects a non-integer factor", () => {
    const result = validateUnitConversions([
      { fromUnit: "box", toUnit: "piece", factorMilli: 12.5 },
    ]);
    expect(result).toMatchObject({ ok: false, reason: "non-integer-factor" });
  });

  it("rejects a non-positive factor", () => {
    expect(validateUnitConversions([{ fromUnit: "a", toUnit: "b", factorMilli: 0 }])).toMatchObject(
      { ok: false, reason: "non-positive-factor" },
    );
  });

  it("rejects a self-conversion", () => {
    expect(
      validateUnitConversions([{ fromUnit: "box", toUnit: "box", factorMilli: 1_000 }]),
    ).toMatchObject({ ok: false, reason: "self-conversion" });
  });

  it("rejects a duplicate edge", () => {
    expect(
      validateUnitConversions([
        { fromUnit: "box", toUnit: "piece", factorMilli: 12_000 },
        { fromUnit: "box", toUnit: "piece", factorMilli: 10_000 },
      ]),
    ).toMatchObject({ ok: false, reason: "duplicate-edge" });
  });

  it("detects a direct cycle and returns the path", () => {
    const result = validateUnitConversions([
      { fromUnit: "box", toUnit: "piece", factorMilli: 12_000 },
      { fromUnit: "piece", toUnit: "box", factorMilli: 83 },
    ]);
    expect(result).toMatchObject({ ok: false, reason: "cycle" });
    if (!result.ok && result.reason === "cycle") {
      expect(result.cycle[0]).toBe(result.cycle[result.cycle.length - 1]);
    }
  });

  it("detects a longer cycle", () => {
    expect(
      validateUnitConversions([
        { fromUnit: "a", toUnit: "b", factorMilli: 1_000 },
        { fromUnit: "b", toUnit: "c", factorMilli: 1_000 },
        { fromUnit: "c", toUnit: "a", factorMilli: 1_000 },
      ]),
    ).toMatchObject({ ok: false, reason: "cycle" });
  });

  it("property: a strictly increasing chain is always acyclic and valid", () => {
    fc.assert(
      fc.property(fc.integer({ min: 2, max: 20 }), (n) => {
        const edges = Array.from({ length: n - 1 }, (_, i) => ({
          fromUnit: `u${i}`,
          toUnit: `u${i + 1}`,
          factorMilli: (i + 1) * 1_000,
        }));
        expect(validateUnitConversions(edges).ok).toBe(true);
      }),
    );
  });
});
