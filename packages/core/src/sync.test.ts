import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  CLOCK_SKEW_THRESHOLD_MS,
  clockSkewMs,
  DEFAULT_GAP_WINDOW_MS,
  extractDedupKeys,
  gapWindowExpiresAt,
  isClockSkewed,
  isWindowExpired,
  maxRowVersion,
  planBatch,
  type SeqDecision,
} from "./sync.js";

describe("planBatch — sequence classification (sync-protocol §5, C4)", () => {
  it("applies a contiguous run from the expected seq", () => {
    const plan = planBatch(5, [5, 6, 7]);
    expect([...plan.decisions.values()]).toEqual(["apply", "apply", "apply"]);
    expect(plan.nextExpectedSeq).toBe(8);
    expect(plan.gapAt).toBeNull();
  });

  it("sorts out-of-order arrivals before classifying", () => {
    const plan = planBatch(5, [7, 5, 6]);
    expect(plan.decisions.get(5)).toBe("apply");
    expect(plan.decisions.get(6)).toBe("apply");
    expect(plan.decisions.get(7)).toBe("apply");
    expect(plan.gapAt).toBeNull();
  });

  it("treats seqs below the expected one as duplicates", () => {
    const plan = planBatch(10, [8, 9, 10, 11]);
    expect(plan.decisions.get(8)).toBe("duplicate");
    expect(plan.decisions.get(9)).toBe("duplicate");
    expect(plan.decisions.get(10)).toBe("apply");
    expect(plan.decisions.get(11)).toBe("apply");
    expect(plan.nextExpectedSeq).toBe(12);
  });

  it("holds everything after the first gap and records where it is", () => {
    const plan = planBatch(5, [5, 7, 8]);
    expect(plan.decisions.get(5)).toBe("apply");
    expect(plan.decisions.get(7)).toBe("held");
    expect(plan.decisions.get(8)).toBe("held");
    expect(plan.nextExpectedSeq).toBe(6);
    expect(plan.gapAt).toBe(6);
  });

  it("a filled gap heals: the next push applies in order with no hold", () => {
    // First push left seq 6 missing; now 6..8 arrive.
    const plan = planBatch(6, [6, 7, 8]);
    expect([...plan.decisions.values()]).toEqual(["apply", "apply", "apply"]);
    expect(plan.gapAt).toBeNull();
  });

  it("deduplicates repeated seqs within one batch", () => {
    const plan = planBatch(5, [5, 5, 6]);
    expect(plan.decisions.size).toBe(2);
    expect(plan.decisions.get(5)).toBe("apply");
    expect(plan.decisions.get(6)).toBe("apply");
    expect(plan.nextExpectedSeq).toBe(7);
  });

  it("rejects negative or non-integer input", () => {
    expect(() => planBatch(-1, [1])).toThrow(RangeError);
    expect(() => planBatch(1, [1.5])).toThrow(RangeError);
  });

  it("property: nextExpectedSeq equals expected + number of applied, and never regresses", () => {
    fc.assert(
      fc.property(
        fc.nat({ max: 1000 }),
        fc.array(fc.nat({ max: 2000 }), { maxLength: 50 }),
        (expected, seqs) => {
          const plan = planBatch(expected, seqs);
          const applied = [...plan.decisions.values()].filter((d) => d === "apply").length;
          expect(plan.nextExpectedSeq).toBe(expected + applied);
          expect(plan.nextExpectedSeq).toBeGreaterThanOrEqual(expected);
        },
      ),
    );
  });

  it("property: applied seqs are exactly the contiguous block [expected, nextExpected)", () => {
    fc.assert(
      fc.property(
        fc.nat({ max: 500 }),
        fc.uniqueArray(fc.nat({ max: 1000 }), { maxLength: 40 }),
        (expected, seqs) => {
          const plan = planBatch(expected, seqs);
          for (const [seq, decision] of plan.decisions) {
            const inAppliedBlock = seq >= expected && seq < plan.nextExpectedSeq;
            if (decision === "apply") expect(inAppliedBlock).toBe(true);
            if (seq < expected) expect(decision).toBe<SeqDecision>("duplicate");
          }
          // A gap exists iff something was held.
          const anyHeld = [...plan.decisions.values()].includes("held");
          expect(plan.gapAt !== null).toBe(anyHeld);
        },
      ),
    );
  });
});

describe("maxRowVersion — pull cursor advance (§4)", () => {
  it("returns the max row_version in a page", () => {
    expect(maxRowVersion([{ rowVersion: 3 }, { rowVersion: 9 }, { rowVersion: 7 }])).toBe(9);
  });
  it("never regresses below the current cursor", () => {
    expect(maxRowVersion([{ rowVersion: 2 }], 5)).toBe(5);
    expect(maxRowVersion([], 5)).toBe(5);
  });
  it("accepts bigint row versions", () => {
    expect(maxRowVersion([{ rowVersion: 10n }], 4n)).toBe(10);
  });
});

describe("gap window (C4)", () => {
  it("computes the expiry from the detection time", () => {
    expect(gapWindowExpiresAt(1000)).toBe(1000 + DEFAULT_GAP_WINDOW_MS);
    expect(gapWindowExpiresAt(1000, 5000)).toBe(6000);
  });
  it("is expired only at or after the window", () => {
    expect(isWindowExpired(6000, 5999)).toBe(false);
    expect(isWindowExpired(6000, 6000)).toBe(true);
    expect(isWindowExpired(6000, 7000)).toBe(true);
  });
});

describe("clock skew (C12)", () => {
  it("is the absolute difference", () => {
    expect(clockSkewMs(1000, 4000)).toBe(3000);
    expect(clockSkewMs(4000, 1000)).toBe(3000);
  });
  it("flags only beyond the threshold", () => {
    expect(isClockSkewed(CLOCK_SKEW_THRESHOLD_MS)).toBe(false);
    expect(isClockSkewed(CLOCK_SKEW_THRESHOLD_MS + 1)).toBe(true);
  });
});

describe("extractDedupKeys (§5, C2)", () => {
  it("pulls saleId and receiptNo when present and non-empty", () => {
    expect(extractDedupKeys({ saleId: "s1", receiptNo: "R-001" })).toEqual({
      saleId: "s1",
      receiptNo: "R-001",
    });
  });
  it("ignores missing, empty or non-string keys", () => {
    expect(extractDedupKeys({})).toEqual({});
    expect(extractDedupKeys({ saleId: "", receiptNo: 5 as unknown as string })).toEqual({});
    expect(extractDedupKeys(null)).toEqual({});
    expect(extractDedupKeys(undefined)).toEqual({});
  });
});
