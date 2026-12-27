import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  applyReceipt,
  receivableMilli,
  type TransferLineQty,
  transferDiscrepancyMilli,
  transferInTransitMilli,
  transferLineBalances,
  transferLineHasDiscrepancy,
} from "./transfer.js";

describe("transferInTransitMilli", () => {
  it("is sent minus received", () => {
    expect(transferInTransitMilli({ sentMilli: 10_000n, receivedMilli: 4_000n })).toBe(6_000n);
    expect(transferInTransitMilli({ sentMilli: 10_000n, receivedMilli: 10_000n })).toBe(0n);
  });
});

describe("discrepancy", () => {
  it("is the unreceived remainder, floored at zero", () => {
    expect(transferDiscrepancyMilli({ sentMilli: 10_000n, receivedMilli: 7_000n })).toBe(3_000n);
    expect(transferDiscrepancyMilli({ sentMilli: 10_000n, receivedMilli: 10_000n })).toBe(0n);
  });
  it("a short receipt has a discrepancy; a full one does not", () => {
    expect(transferLineHasDiscrepancy({ sentMilli: 5_000n, receivedMilli: 3_000n })).toBe(true);
    expect(transferLineHasDiscrepancy({ sentMilli: 5_000n, receivedMilli: 5_000n })).toBe(false);
  });
});

describe("receivableMilli / applyReceipt", () => {
  it("cannot receive more than is in transit", () => {
    const line: TransferLineQty = { sentMilli: 5_000n, receivedMilli: 2_000n };
    expect(receivableMilli(line)).toBe(3_000n);
    expect(() => applyReceipt(line, 4_000n)).toThrow(/in transit/);
    expect(() => applyReceipt(line, 0n)).toThrow(/> 0/);
    expect(applyReceipt(line, 3_000n)).toEqual({ sentMilli: 5_000n, receivedMilli: 5_000n });
  });
});

describe("transferLineBalances — the invariant (property)", () => {
  // A transfer never loses stock: for any sequence of partial receipts that never
  // exceed what is in transit, sent === inTransit + received throughout.
  it("sent === inTransit + received across random receipt sequences", () => {
    fc.assert(
      fc.property(
        fc.bigInt({ min: 0n, max: 1_000_000n }),
        fc.array(fc.bigInt({ min: 1n, max: 1_000_000n }), { maxLength: 20 }),
        (sentMilli, receipts) => {
          let line: TransferLineQty = { sentMilli, receivedMilli: 0n };
          expect(transferLineBalances(line)).toBe(true);
          for (const r of receipts) {
            const room = receivableMilli(line);
            if (room === 0n) break;
            const take = r > room ? room : r;
            line = applyReceipt(line, take);
            // invariant holds after every receipt
            expect(transferLineBalances(line)).toBe(true);
            expect(transferInTransitMilli(line) + line.receivedMilli).toBe(line.sentMilli);
          }
          // on close, discrepancy accounts for any remaining in-transit
          expect(transferDiscrepancyMilli(line)).toBe(transferInTransitMilli(line));
        },
      ),
    );
  });

  it("rejects malformed lines (received > sent, negatives)", () => {
    expect(transferLineBalances({ sentMilli: 1_000n, receivedMilli: 2_000n })).toBe(false);
    expect(transferLineBalances({ sentMilli: -1n, receivedMilli: 0n })).toBe(false);
    expect(transferLineBalances({ sentMilli: 0n, receivedMilli: -1n })).toBe(false);
  });
});
