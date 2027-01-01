import { describe, expect, it } from "vitest";
import { buildReturn, buildReverse, type LoadedSale } from "./returns.js";

const sale: LoadedSale = {
  saleId: "11111111-1111-7111-8111-111111111111",
  terminalId: "term-a",
  locationId: "loc-a",
  currency: "LKR",
  customerId: "cust-1",
  changeMinor: 0,
  loyaltyEarned: 10,
  lines: [
    {
      lineNo: 1,
      variantId: "var-1",
      name: "Rice 5kg",
      qtyMilli: 3_000,
      netMinor: 3_000,
      taxMinor: 540,
      grossMinor: 3_540,
    },
    {
      lineNo: 2,
      variantId: "var-2",
      name: "Soap",
      qtyMilli: 1_000,
      netMinor: 200,
      taxMinor: 36,
      grossMinor: 236,
    },
  ],
  tenders: [
    { kind: "cash", amountMinor: 2_000 },
    { kind: "card", amountMinor: 1_776 },
  ],
};

const base = {
  terminalId: "term-a",
  locationId: "loc-a",
  businessDate: "2027-01-01",
  occurredAt: "2027-01-01T10:00:00.000Z",
};

describe("buildReverse", () => {
  it("mirrors the sale's cash and card tenders as refunds (card carries its reference)", () => {
    const r = buildReverse({
      reverseId: "rev-1",
      commandId: "cmd-1",
      sale,
      reason: "customer changed mind",
      cardReference: "RRN-42",
      ...base,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.command.payload.refunds).toEqual([
      { kind: "cash", amountMinor: 2_000 },
      { kind: "card", amountMinor: 1_776, cardReference: "RRN-42" },
    ]);
    expect(r.command.payload.originalSaleId).toBe(sale.saleId);
  });

  it("refunds the cash the drawer kept, not the cash tendered", () => {
    const refundsOf = (amounts: number[], changeMinor: number) => {
      const tenders = amounts.map((amountMinor) => ({ kind: "cash" as const, amountMinor }));
      const r = buildReverse({
        reverseId: "rev-1",
        commandId: "cmd-1",
        sale: { ...sale, tenders, changeMinor },
        reason: "x",
        ...base,
      });
      return r.ok ? r.command.payload.refunds : null;
    };
    expect(refundsOf([100_000], 15_000)).toEqual([{ kind: "cash", amountMinor: 85_000 }]);
    // Change larger than the first of two cash tenders.
    expect(refundsOf([10_000, 50_000], 15_000)).toEqual([{ kind: "cash", amountMinor: 45_000 }]);
  });

  it("refuses a card-settled reversal with no reference", () => {
    const r = buildReverse({ reverseId: "rev-1", commandId: "cmd-1", sale, reason: "x", ...base });
    expect(r).toEqual({ ok: false, reason: "card_reference_required" });
  });

  it("requires a manual reference to reverse another terminal's sale (C11)", () => {
    const r = buildReverse({
      reverseId: "rev-1",
      commandId: "cmd-1",
      sale: { ...sale, terminalId: "term-b", tenders: [{ kind: "cash", amountMinor: 3_776 }] },
      reason: "x",
      ...base,
    });
    expect(r).toEqual({ ok: false, reason: "cross_terminal_reference_required" });
  });
});

describe("buildReturn", () => {
  it("prorates a partial return and pays the refund on the chosen cash tender", () => {
    const r = buildReturn({
      returnId: "ret-1",
      commandId: "cmd-2",
      sale,
      selections: [{ saleLineNo: 1, qtyMilli: 1_000, disposition: "restock" }],
      reason: "one bag damaged in transit",
      currency: "LKR",
      refund: { kind: "cash" },
      ...base,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // One of three units: 3540 * 1000/3000 = 1180.
    expect(r.refundTotalMinor).toBe(1_180);
    expect(r.command.payload.lines).toHaveLength(1);
    expect(r.command.payload.refunds[0]).toEqual({ kind: "cash", amountMinor: 1_180 });
  });

  it("rejects returning more than was sold", () => {
    const r = buildReturn({
      returnId: "ret-1",
      commandId: "cmd-2",
      sale,
      selections: [{ saleLineNo: 2, qtyMilli: 2_000, disposition: "restock" }],
      reason: "x",
      currency: "LKR",
      refund: { kind: "cash" },
      ...base,
    });
    expect(r).toEqual({ ok: false, reason: "exceeds_sold", saleLineNo: 2 });
  });

  it("requires a reference for a card refund", () => {
    const r = buildReturn({
      returnId: "ret-1",
      commandId: "cmd-2",
      sale,
      selections: [{ saleLineNo: 2, qtyMilli: 1_000, disposition: "restock" }],
      reason: "x",
      currency: "LKR",
      refund: { kind: "card" },
      ...base,
    });
    expect(r).toEqual({ ok: false, reason: "card_reference_required" });
  });

  const batchedSale: LoadedSale = {
    ...sale,
    lines: [
      {
        lineNo: 1,
        variantId: "var-b",
        name: "Paracetamol",
        qtyMilli: 5_000,
        netMinor: 5_000,
        taxMinor: 0,
        grossMinor: 5_000,
        batch: [{ batchId: "batch-x", qtyMilli: 5_000 }],
      },
    ],
    tenders: [{ kind: "cash", amountMinor: 5_000 }],
  };

  it("omits the batch on a partial return (server restocks only the returned qty, no over-restock)", () => {
    const r = buildReturn({
      returnId: "ret-3",
      commandId: "cmd-3",
      sale: batchedSale,
      selections: [{ saleLineNo: 1, qtyMilli: 2_000, disposition: "restock" }],
      reason: "two strips damaged",
      currency: "LKR",
      refund: { kind: "cash" },
      ...base,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.command.payload.lines[0]?.qtyMilli).toBe(2_000);
    expect(r.command.payload.lines[0]?.batch).toBeUndefined();
  });

  it("keeps the batch when the whole untouched line is returned", () => {
    const r = buildReturn({
      returnId: "ret-4",
      commandId: "cmd-4",
      sale: batchedSale,
      selections: [{ saleLineNo: 1, qtyMilli: 5_000, disposition: "restock" }],
      reason: "full return",
      currency: "LKR",
      refund: { kind: "cash" },
      ...base,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.command.payload.lines[0]?.batch).toEqual([{ batchId: "batch-x", qtyMilli: 5_000 }]);
  });

  it("builds a blind return from supplied lines", () => {
    const r = buildReturn({
      returnId: "ret-1",
      commandId: "cmd-2",
      blind: true,
      blindLines: [
        {
          variantId: "var-9",
          name: "Unknown",
          qtyMilli: 1_000,
          grossMinor: 500,
          disposition: "writeoff",
          writeoffReason: "no receipt, damaged",
        },
      ],
      reason: "blind return",
      currency: "LKR",
      refund: { kind: "cash" },
      ...base,
    });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.command.payload.blind).toBe(true);
    expect(r.command.payload.originalSaleId).toBeUndefined();
    expect(r.refundTotalMinor).toBe(500);
  });
});
