import { describe, expect, it } from "vitest";
import { type AvailableBatch, drawTotalMilli, planFefo, planManual } from "./batch-pick.js";

const ASOF = "2026-12-30";

function batch(over: Partial<AvailableBatch> & Pick<AvailableBatch, "batchId">): AvailableBatch {
  return { expiry: null, availableMilli: 10000n, mrpOverrideMinor: null, ...over };
}

const batches: AvailableBatch[] = [
  batch({ batchId: "expired", expiry: "2026-06-30", availableMilli: 5000n }),
  batch({ batchId: "soon", expiry: "2027-01-31", availableMilli: 3000n, mrpOverrideMinor: 9500 }),
  batch({ batchId: "later", expiry: "2027-12-31", availableMilli: 8000n }),
];

describe("planFefo", () => {
  it("draws earliest-expiry first and skips expired when blocking", () => {
    const plan = planFefo(batches, 4000n, { asOf: ASOF, blockExpired: true });
    expect(plan.draws.map((d) => d.batchId)).toEqual(["soon", "later"]);
    expect(plan.draws[0]?.qtyMilli).toBe(3000n);
    expect(plan.draws[1]?.qtyMilli).toBe(1000n);
    expect(plan.draws[0]?.mrpOverrideMinor).toBe(9500);
    expect(plan.shortfallMilli).toBe(0n);
  });

  it("reports a shortfall when stock is insufficient", () => {
    const plan = planFefo(batches, 20000n, { asOf: ASOF, blockExpired: true });
    expect(plan.shortfallMilli).toBe(9000n); // 3000 + 8000 drawn of 20000
    expect(drawTotalMilli(plan.draws)).toBe(11000n);
  });

  it("would draw the expired batch only when blocking is off (retail)", () => {
    const plan = planFefo(batches, 4000n, { asOf: ASOF, blockExpired: false });
    expect(plan.draws[0]?.batchId).toBe("expired");
  });
});

describe("planManual", () => {
  it("accepts a valid pick within stock", () => {
    const plan = planManual([{ batchId: "later", qtyMilli: 2000n }], batches, {
      asOf: ASOF,
      blockExpired: true,
    });
    expect(plan.ok && plan.draws[0]?.batchId).toBe("later");
  });

  it("blocks an expired batch under pharmacy rules (offline)", () => {
    const plan = planManual([{ batchId: "expired", qtyMilli: 1000n }], batches, {
      asOf: ASOF,
      blockExpired: true,
    });
    expect(plan).toEqual({ ok: false, reason: "expired", batchId: "expired" });
  });

  it("refuses a draw larger than the batch on-hand", () => {
    const plan = planManual([{ batchId: "soon", qtyMilli: 9999n }], batches, {
      asOf: ASOF,
      blockExpired: true,
    });
    expect(plan).toEqual({ ok: false, reason: "insufficient", batchId: "soon" });
  });

  it("refuses an unknown batch", () => {
    const plan = planManual([{ batchId: "ghost", qtyMilli: 1n }], batches, {
      asOf: ASOF,
      blockExpired: true,
    });
    expect(plan).toEqual({ ok: false, reason: "unknown-batch", batchId: "ghost" });
  });
});
