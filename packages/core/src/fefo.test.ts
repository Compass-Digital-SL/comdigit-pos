import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  allocateFefo,
  type BatchStock,
  compareFefo,
  effectiveMrpMinor,
  isBatchExpired,
  sortFefo,
} from "./fefo.js";

describe("isBatchExpired", () => {
  it("treats the expiry date itself as still good (last good day)", () => {
    expect(isBatchExpired("2026-06-15", "2026-06-15")).toBe(false);
    expect(isBatchExpired("2026-06-15", "2026-06-16")).toBe(true);
    expect(isBatchExpired("2026-06-15", "2026-06-14")).toBe(false);
  });
  it("a batch with no expiry never expires", () => {
    expect(isBatchExpired(null, "2099-01-01")).toBe(false);
  });
});

describe("compareFefo / sortFefo", () => {
  it("orders earliest expiry first, no-expiry last, ties by batchId", () => {
    const batches: BatchStock[] = [
      { batchId: "c", expiry: null, availableMilli: 1n },
      { batchId: "b", expiry: "2026-02-01", availableMilli: 1n },
      { batchId: "a", expiry: "2026-02-01", availableMilli: 1n },
      { batchId: "d", expiry: "2026-01-01", availableMilli: 1n },
    ];
    expect(sortFefo(batches).map((b) => b.batchId)).toEqual(["d", "a", "b", "c"]);
  });
  it("is a total order (antisymmetric)", () => {
    const x: BatchStock = { batchId: "x", expiry: "2026-01-01", availableMilli: 1n };
    const y: BatchStock = { batchId: "y", expiry: "2026-03-01", availableMilli: 1n };
    expect(Math.sign(compareFefo(x, y))).toBe(-Math.sign(compareFefo(y, x)));
  });
});

describe("allocateFefo — fixtures", () => {
  const asOf = "2026-06-01";
  it("draws from the earliest-expiry batch first", () => {
    const batches: BatchStock[] = [
      { batchId: "late", expiry: "2026-12-01", availableMilli: 10_000n },
      { batchId: "early", expiry: "2026-07-01", availableMilli: 10_000n },
    ];
    const r = allocateFefo(batches, 5_000n, { asOf });
    expect(r.lines).toEqual([{ batchId: "early", qtyMilli: 5_000n }]);
    expect(r.shortfallMilli).toBe(0n);
  });
  it("spans batches when the earliest is insufficient", () => {
    const batches: BatchStock[] = [
      { batchId: "early", expiry: "2026-07-01", availableMilli: 3_000n },
      { batchId: "late", expiry: "2026-12-01", availableMilli: 10_000n },
    ];
    const r = allocateFefo(batches, 5_000n, { asOf });
    expect(r.lines).toEqual([
      { batchId: "early", qtyMilli: 3_000n },
      { batchId: "late", qtyMilli: 2_000n },
    ]);
    expect(r.allocatedMilli).toBe(5_000n);
  });
  it("never draws expired stock under pharmacy rules and reports the shortfall", () => {
    const batches: BatchStock[] = [
      { batchId: "expired", expiry: "2026-05-31", availableMilli: 10_000n },
      { batchId: "good", expiry: "2026-07-01", availableMilli: 2_000n },
    ];
    const r = allocateFefo(batches, 5_000n, { asOf, blockExpired: true });
    expect(r.lines).toEqual([{ batchId: "good", qtyMilli: 2_000n }]);
    expect(r.shortfallMilli).toBe(3_000n);
  });
  it("may draw expired stock when the block is off (retail), still FEFO", () => {
    const batches: BatchStock[] = [
      { batchId: "expired", expiry: "2026-05-31", availableMilli: 10_000n },
      { batchId: "good", expiry: "2026-07-01", availableMilli: 2_000n },
    ];
    const r = allocateFefo(batches, 5_000n, { asOf, blockExpired: false });
    expect(r.lines[0]?.batchId).toBe("expired");
    expect(r.allocatedMilli).toBe(5_000n);
  });
  it("allocates nothing for a zero requirement", () => {
    const batches: BatchStock[] = [{ batchId: "a", expiry: null, availableMilli: 10_000n }];
    expect(allocateFefo(batches, 0n, { asOf })).toEqual({
      lines: [],
      allocatedMilli: 0n,
      shortfallMilli: 0n,
    });
  });
  it("rejects a negative requirement", () => {
    expect(() => allocateFefo([], -1n, { asOf })).toThrow(RangeError);
  });
});

// --- Properties ------------------------------------------------------------

const asOf = "2026-06-01";
const batchArb = fc.record({
  batchId: fc.uuid(),
  expiry: fc.option(
    fc
      .date({ min: new Date("2025-01-01"), max: new Date("2027-12-31"), noInvalidDate: true })
      .map((d) => d.toISOString().slice(0, 10)),
    { nil: null },
  ),
  availableMilli: fc.bigInt({ min: 0n, max: 1_000_000n }),
});
// Distinct batchIds so a set of batches is well-formed.
const batchesArb = fc
  .array(batchArb, { maxLength: 12 })
  .map((bs) => Array.from(new Map(bs.map((b) => [b.batchId, b])).values()));
const requiredArb = fc.bigInt({ min: 0n, max: 2_000_000n });

describe("allocateFefo — properties", () => {
  it("allocated lines are in non-decreasing expiry order (FEFO)", () => {
    fc.assert(
      fc.property(batchesArb, requiredArb, fc.boolean(), (batches, required, blockExpired) => {
        const { lines } = allocateFefo(batches, required, { asOf, blockExpired });
        const byId = new Map(batches.map((b) => [b.batchId, b]));
        for (let i = 1; i < lines.length; i++) {
          const prev = byId.get(lines[i - 1]!.batchId)!;
          const cur = byId.get(lines[i]!.batchId)!;
          expect(compareFefo(prev, cur)).toBeLessThanOrEqual(0);
        }
      }),
    );
  });

  it("never allocates expired stock when the block is on (pharmacy)", () => {
    fc.assert(
      fc.property(batchesArb, requiredArb, (batches, required) => {
        const { lines } = allocateFefo(batches, required, { asOf, blockExpired: true });
        const byId = new Map(batches.map((b) => [b.batchId, b]));
        for (const line of lines) {
          expect(isBatchExpired(byId.get(line.batchId)!.expiry, asOf)).toBe(false);
        }
      }),
    );
  });

  it("allocated = min(required, total eligible on-hand); shortfall ≥ 0 and consistent", () => {
    fc.assert(
      fc.property(batchesArb, requiredArb, fc.boolean(), (batches, required, blockExpired) => {
        const eligible = batches
          .filter((b) => b.availableMilli > 0n && !(blockExpired && isBatchExpired(b.expiry, asOf)))
          .reduce((s, b) => s + b.availableMilli, 0n);
        const expected = required < eligible ? required : eligible;
        const r = allocateFefo(batches, required, { asOf, blockExpired });
        expect(r.allocatedMilli).toBe(expected);
        expect(r.shortfallMilli).toBe(required - expected);
        expect(r.shortfallMilli >= 0n).toBe(true);
      }),
    );
  });

  it("never draws more than a batch has, and every line is positive", () => {
    fc.assert(
      fc.property(batchesArb, requiredArb, fc.boolean(), (batches, required, blockExpired) => {
        const byId = new Map(batches.map((b) => [b.batchId, b]));
        const seen = new Set<string>();
        for (const line of allocateFefo(batches, required, { asOf, blockExpired }).lines) {
          expect(line.qtyMilli > 0n).toBe(true);
          expect(line.qtyMilli).toBeLessThanOrEqual(byId.get(line.batchId)!.availableMilli);
          expect(seen.has(line.batchId)).toBe(false); // each batch at most once
          seen.add(line.batchId);
        }
      }),
    );
  });

  it("is deterministic", () => {
    fc.assert(
      fc.property(batchesArb, requiredArb, (batches, required) => {
        const a = allocateFefo(batches, required, { asOf });
        const b = allocateFefo(batches, required, { asOf });
        expect(a).toEqual(b);
      }),
    );
  });
});

describe("effectiveMrpMinor", () => {
  it("prefers the batch override over the product MRP", () => {
    expect(effectiveMrpMinor(1000n, 900n)).toBe(900n);
  });
  it("falls back to the product MRP when there is no override", () => {
    expect(effectiveMrpMinor(1000n, null)).toBe(1000n);
  });
  it("is null when neither is set", () => {
    expect(effectiveMrpMinor(null, null)).toBeNull();
  });
  it("uses the batch override even when the product has no MRP", () => {
    expect(effectiveMrpMinor(null, 750n)).toBe(750n);
  });
});
