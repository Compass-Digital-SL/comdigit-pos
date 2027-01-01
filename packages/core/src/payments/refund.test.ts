import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  checkReturnQty,
  type LineRefundAmounts,
  prorateRefund,
  refundGrossTotal,
  returnableMilli,
  validateRefundTender,
} from "./refund.js";

describe("returnableMilli", () => {
  it("is sold minus already returned", () => {
    expect(returnableMilli({ soldQtyMilli: 5_000n, returnedQtyMilli: 2_000n })).toBe(3_000n);
  });
  it("never goes negative", () => {
    expect(returnableMilli({ soldQtyMilli: 1_000n, returnedQtyMilli: 4_000n })).toBe(0n);
  });
});

describe("checkReturnQty", () => {
  const line = { soldQtyMilli: 3_000n, returnedQtyMilli: 1_000n };
  it("rejects zero or negative", () => {
    expect(checkReturnQty(0n, line)).toEqual({ ok: false, reason: "non_positive" });
    expect(checkReturnQty(-1n, line)).toEqual({ ok: false, reason: "non_positive" });
  });
  it("rejects more than the remaining returnable", () => {
    expect(checkReturnQty(2_001n, line)).toEqual({ ok: false, reason: "exceeds_sold" });
  });
  it("accepts up to the remaining returnable", () => {
    expect(checkReturnQty(2_000n, line)).toEqual({ ok: true });
    expect(checkReturnQty(1n, line)).toEqual({ ok: true });
  });
});

describe("prorateRefund", () => {
  const remaining = { netMinor: 1_000n, taxMinor: 180n, grossMinor: 1_180n };
  it("refunds the remaining amounts exactly on a full return", () => {
    expect(
      prorateRefund({
        remaining,
        remainingQtyMilli: 4_000n,
        requestedQtyMilli: 4_000n,
        currency: "LKR",
      }),
    ).toEqual({ netMinor: 1_000n, taxMinor: 180n, grossMinor: 1_180n });
  });
  it("prorates by quantity on a partial return and keeps tax = gross - net", () => {
    const r = prorateRefund({
      remaining,
      remainingQtyMilli: 4_000n,
      requestedQtyMilli: 1_000n,
      currency: "LKR",
    });
    expect(r.netMinor).toBe(250n);
    expect(r.grossMinor).toBe(295n);
    expect(r.taxMinor).toBe(r.grossMinor - r.netMinor);
  });
});

describe("validateRefundTender", () => {
  it("requires a reference for a card refund", () => {
    expect(validateRefundTender({ kind: "card", amountMinor: 500n })).toEqual({
      ok: false,
      reason: "card_reference_required",
    });
    expect(validateRefundTender({ kind: "card", amountMinor: 500n, cardReference: "  " })).toEqual({
      ok: false,
      reason: "card_reference_required",
    });
    expect(
      validateRefundTender({ kind: "card", amountMinor: 500n, cardReference: "RRN-99" }),
    ).toEqual({ ok: true });
  });
  it("accepts a positive cash refund without a reference", () => {
    expect(validateRefundTender({ kind: "cash", amountMinor: 500n })).toEqual({ ok: true });
  });
  it("rejects a non-positive refund amount", () => {
    expect(validateRefundTender({ kind: "cash", amountMinor: 0n })).toEqual({
      ok: false,
      reason: "non_positive",
    });
  });
});

describe("refund proration — property: no drift, never exceeds original (AC: Σ returns ≤ sold)", () => {
  it("a sequence of partial returns summing to the full quantity refunds exactly the original, each capped by remaining", () => {
    fc.assert(
      fc.property(
        fc.record({
          netMinor: fc.bigInt({ min: 0n, max: 100_000_000n }),
          taxMinor: fc.bigInt({ min: 0n, max: 100_000_000n }),
          soldUnits: fc.integer({ min: 1, max: 50 }),
          // A partition of soldUnits into 1..soldUnits return chunks.
          chunks: fc.array(fc.integer({ min: 1, max: 50 }), { minLength: 1, maxLength: 50 }),
        }),
        ({ netMinor, taxMinor, soldUnits, chunks }) => {
          const soldMilli = BigInt(soldUnits) * 1_000n;
          const grossMinor = netMinor + taxMinor;

          // Normalise the chunks into a partition of soldUnits (units of 1000 milli).
          const picks: bigint[] = [];
          let left = soldUnits;
          for (const c of chunks) {
            if (left <= 0) break;
            const take = Math.min(c, left);
            picks.push(BigInt(take) * 1_000n);
            left -= take;
          }
          if (left > 0) picks.push(BigInt(left) * 1_000n);

          let returnedMilli = 0n;
          let remNet = netMinor;
          let remTax = taxMinor;
          let remGross = grossMinor;
          const refunds: LineRefundAmounts[] = [];

          for (const reqMilli of picks) {
            const remainingQty = soldMilli - returnedMilli;
            // The guard must always allow a chunk from a valid partition.
            expect(
              checkReturnQty(reqMilli, {
                soldQtyMilli: soldMilli,
                returnedQtyMilli: returnedMilli,
              }).ok,
            ).toBe(true);
            const r = prorateRefund({
              remaining: { netMinor: remNet, taxMinor: remTax, grossMinor: remGross },
              remainingQtyMilli: remainingQty,
              requestedQtyMilli: reqMilli,
              currency: "LKR",
            });
            // Each refund is consistent and within the remaining amounts.
            expect(r.taxMinor).toBe(r.grossMinor - r.netMinor);
            expect(r.netMinor).toBeLessThanOrEqual(remNet);
            expect(r.grossMinor).toBeLessThanOrEqual(remGross);
            refunds.push(r);
            returnedMilli += reqMilli;
            remNet -= r.netMinor;
            remTax -= r.taxMinor;
            remGross -= r.grossMinor;
          }

          // The whole quantity was returned, and the refunds sum to the original
          // exactly — no minor unit created or lost across partial returns.
          expect(returnedMilli).toBe(soldMilli);
          expect(refundGrossTotal(refunds)).toBe(grossMinor);
          expect(refunds.reduce((a, r) => a + r.netMinor, 0n)).toBe(netMinor);
          expect(refunds.reduce((a, r) => a + r.taxMinor, 0n)).toBe(taxMinor);
        },
      ),
    );
  });
});
