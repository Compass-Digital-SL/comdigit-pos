import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type CostState,
  evaluateOversell,
  isReceiptReason,
  isValidImei,
  isValidSerialNumber,
  luhnValid,
  type MOVEMENT_REASONS,
  weightedAverageCost,
} from "./inventory.js";

describe("isReceiptReason", () => {
  it("marks opening, grn and transfer_in as receipts", () => {
    expect(isReceiptReason("opening")).toBe(true);
    expect(isReceiptReason("grn")).toBe(true);
    expect(isReceiptReason("transfer_in")).toBe(true);
  });
  it("does not mark issues or corrections as receipts", () => {
    for (const r of ["sale", "return", "adjustment", "transfer_out", "count_variance", "reversal"])
      expect(isReceiptReason(r as (typeof MOVEMENT_REASONS)[number])).toBe(false);
  });
});

describe("weightedAverageCost", () => {
  it("adopts the receipt cost on the first receipt into an empty position", () => {
    const prev: CostState = { onHandMilli: 0n, avgCostMinor: 0n };
    expect(weightedAverageCost(prev, { qtyMilli: 10_000n, unitCostMinor: 500n })).toBe(500n);
  });

  it("matches hand-calculated fixtures", () => {
    // 10 units @ 100, then receive 10 @ 200 → (1000 + 2000) / 20 = 150.
    expect(
      weightedAverageCost(
        { onHandMilli: 10_000n, avgCostMinor: 100n },
        { qtyMilli: 10_000n, unitCostMinor: 200n },
      ),
    ).toBe(150n);
    // 30 @ 100, receive 10 @ 140 → (3000 + 1400) / 40 = 110.
    expect(
      weightedAverageCost(
        { onHandMilli: 30_000n, avgCostMinor: 100n },
        { qtyMilli: 10_000n, unitCostMinor: 140n },
      ),
    ).toBe(110n);
    // Fractional average rounds half-up: 3 @ 100, receive 1 @ 101 → 401/4 = 100.25 → 100.
    expect(
      weightedAverageCost(
        { onHandMilli: 3_000n, avgCostMinor: 100n },
        { qtyMilli: 1_000n, unitCostMinor: 101n },
      ),
    ).toBe(100n);
    // 1 @ 100, receive 1 @ 101 → 201/2 = 100.5 → 101 (half-up).
    expect(
      weightedAverageCost(
        { onHandMilli: 1_000n, avgCostMinor: 100n },
        { qtyMilli: 1_000n, unitCostMinor: 101n },
      ),
    ).toBe(101n);
  });

  it("leaves the average unchanged on a zero-quantity receipt", () => {
    expect(
      weightedAverageCost(
        { onHandMilli: 5_000n, avgCostMinor: 123n },
        { qtyMilli: 0n, unitCostMinor: 999n },
      ),
    ).toBe(123n);
  });

  it("treats a negative on-hand as an empty basis (receipt cost wins)", () => {
    expect(
      weightedAverageCost(
        { onHandMilli: -2_000n, avgCostMinor: 100n },
        { qtyMilli: 4_000n, unitCostMinor: 250n },
      ),
    ).toBe(250n);
  });

  it("rejects negative receipt inputs", () => {
    expect(() =>
      weightedAverageCost(
        { onHandMilli: 0n, avgCostMinor: 0n },
        { qtyMilli: -1n, unitCostMinor: 0n },
      ),
    ).toThrow();
    expect(() =>
      weightedAverageCost(
        { onHandMilli: 0n, avgCostMinor: 0n },
        { qtyMilli: 1n, unitCostMinor: -1n },
      ),
    ).toThrow();
  });

  it("property: the average stays within the min/max of old and received cost", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 1_000_000_000n }),
        fc.bigInt({ min: 0n, max: 1_000_000n }),
        fc.bigInt({ min: 1n, max: 1_000_000_000n }),
        fc.bigInt({ min: 0n, max: 1_000_000n }),
        (onHandMilli, avgCostMinor, qtyMilli, unitCostMinor) => {
          const next = weightedAverageCost(
            { onHandMilli, avgCostMinor },
            { qtyMilli, unitCostMinor },
          );
          const lo = avgCostMinor < unitCostMinor ? avgCostMinor : unitCostMinor; // bigint min
          const hi = avgCostMinor > unitCostMinor ? avgCostMinor : unitCostMinor; // bigint max
          // Allow 1 minor unit of rounding slack at the boundaries.
          expect(next).toBeGreaterThanOrEqual(lo - 1n);
          expect(next).toBeLessThanOrEqual(hi + 1n);
        },
      ),
    );
  });
});

describe("evaluateOversell", () => {
  it("flags a sale that drives the balance negative", () => {
    const o = evaluateOversell(1_000n, -3_000n, "allow");
    expect(o.resultingMilli).toBe(-2_000n);
    expect(o.negative).toBe(true);
    expect(o.flagged).toBe(true);
  });
  it("does not flag an inbound movement even if the result is negative", () => {
    // Starting negative, a receipt that is still net-negative is not an oversell.
    const o = evaluateOversell(-5_000n, 2_000n, "warn");
    expect(o.resultingMilli).toBe(-3_000n);
    expect(o.flagged).toBe(false);
  });
  it("does not flag a sale that stays in stock", () => {
    const o = evaluateOversell(5_000n, -2_000n, "allow");
    expect(o.negative).toBe(false);
    expect(o.flagged).toBe(false);
  });
});

describe("luhn / IMEI", () => {
  it("validates a known-good IMEI", () => {
    expect(isValidImei("490154203237518")).toBe(true);
    expect(luhnValid("490154203237518")).toBe(true);
  });
  it("rejects a bad check digit, wrong length and non-digits", () => {
    expect(isValidImei("490154203237519")).toBe(false); // check digit off by one
    expect(isValidImei("12345678901234")).toBe(false); // 14 digits
    expect(isValidImei("4901542032375180")).toBe(false); // 16 digits
    expect(isValidImei("49015420323751a")).toBe(false);
  });
  it("trims surrounding whitespace", () => {
    expect(isValidImei("  490154203237518 ")).toBe(true);
  });
});

describe("isValidSerialNumber", () => {
  it("accepts any bounded non-empty string for a plain serial", () => {
    expect(isValidSerialNumber("SN-ABC-001", "serial")).toBe(true);
    expect(isValidSerialNumber("", "serial")).toBe(false);
    expect(isValidSerialNumber("x".repeat(129), "serial")).toBe(false);
  });
  it("requires a valid IMEI for an imei serial", () => {
    expect(isValidSerialNumber("490154203237518", "imei")).toBe(true);
    expect(isValidSerialNumber("SN-ABC-001", "imei")).toBe(false);
  });
});
