import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  type CashMovementKind,
  cashMovement,
  cashVariance,
  countedCash,
  denominationsFor,
  saleCashMovements,
  summariseCash,
  varianceExceeds,
} from "./cash.js";
import {
  addRefundToTotals,
  addSaleToTotals,
  buildShiftReport,
  EMPTY_SALES_TOTALS,
  shiftReportToWire,
} from "./report.js";
import {
  type BankSettlementLine,
  type PosCardTransaction,
  parseSettlementCsv,
  reconcileCards,
} from "./settlement.js";

const amount = fc.bigInt({ min: 0n, max: 10_000_000n });

describe("expected cash", () => {
  it("is float + cash sales − change − refunds + paid in − paid out, in any order", () => {
    const entry = fc.record({
      kind: fc.constantFrom<CashMovementKind>(
        "float",
        "sale",
        "change",
        "paid_in",
        "paid_out",
        "refund",
        "no_sale",
      ),
      amount,
    });
    fc.assert(
      fc.property(fc.array(entry, { maxLength: 60 }), (entries) => {
        // Independent oracle: total the magnitudes per kind, then apply the formula.
        const total = (k: CashMovementKind) =>
          entries.filter((e) => e.kind === k).reduce((a, e) => a + e.amount, 0n);
        const formula =
          total("float") +
          total("sale") -
          total("change") -
          total("refund") +
          total("paid_in") -
          total("paid_out");
        const ledger = entries.map((e) =>
          cashMovement(e.kind, e.kind === "no_sale" ? 0n : e.amount),
        );
        expect(summariseCash(ledger).expectedMinor).toBe(formula);
        expect(summariseCash([...ledger].reverse())).toEqual(summariseCash(ledger));
      }),
    );
  });

  it("nets a cash sale to what the customer owed", () => {
    fc.assert(
      fc.property(amount, amount, (due, extra) => {
        const ledger = saleCashMovements(due + extra, extra);
        expect(summariseCash(ledger).expectedMinor).toBe(due);
      }),
    );
  });

  it("refuses a negative magnitude and a no-sale that moves cash", () => {
    expect(() => cashMovement("paid_in", -1n)).toThrow(RangeError);
    expect(() => cashMovement("no_sale", 1n)).toThrow(RangeError);
  });
});

describe("denomination count and variance", () => {
  it("totals the pieces", () => {
    expect(
      countedCash([
        { denominationMinor: 500_000, quantity: 2 },
        { denominationMinor: 2_000, quantity: 3 },
      ]),
    ).toBe(1_006_000n);
    expect(countedCash([])).toBe(0n);
  });

  it("refuses fractional or negative pieces", () => {
    expect(() => countedCash([{ denominationMinor: 100, quantity: 1.5 }])).toThrow(RangeError);
    expect(() => countedCash([{ denominationMinor: 100, quantity: -1 }])).toThrow(RangeError);
  });

  it("lists denominations largest first", () => {
    const d = denominationsFor("LKR");
    expect([...d].sort((a, b) => b - a)).toEqual(d);
  });

  it("flags a variance beyond the threshold, short or over", () => {
    expect(cashVariance(900n, 1000n)).toBe(-100n);
    expect(varianceExceeds(-100n, 100n)).toBe(false);
    expect(varianceExceeds(-101n, 100n)).toBe(true);
    expect(varianceExceeds(101n, 100n)).toBe(true);
  });
});

const pos = (over: Partial<PosCardTransaction> & { ref: string }): PosCardTransaction => ({
  approvalCode: "123456",
  last4: "4242",
  amountMinor: 50_000n,
  state: "approved",
  ...over,
});
const bank = (over: Partial<BankSettlementLine> = {}): BankSettlementLine => ({
  approvalCode: "123456",
  last4: "4242",
  amountMinor: 50_000n,
  ...over,
});

describe("card reconciliation", () => {
  it("matches on code + amount + last 4 and lists the rest both ways", () => {
    const r = reconcileCards(
      [
        pos({ ref: "ok" }),
        pos({ ref: "wrong-amount", approvalCode: "222222" }),
        pos({ ref: "voided", approvalCode: "333333", state: "voided" }),
      ],
      [bank(), bank({ approvalCode: "222222", amountMinor: 49_999n })],
    );
    expect(r.matched.map((m) => m.pos.ref)).toEqual(["ok"]);
    expect(r.unmatchedPos.map((p) => p.ref)).toEqual(["wrong-amount"]);
    expect(r.unmatchedBank.map((b) => b.approvalCode)).toEqual(["222222"]);
  });

  it("does not match different cards that share a code and amount", () => {
    const r = reconcileCards([pos({ ref: "a", last4: "1111" })], [bank({ last4: "2222" })]);
    expect(r.matched).toHaveLength(0);
    expect(r.unmatchedPos).toHaveLength(1);
    expect(r.unmatchedBank).toHaveLength(1);
  });

  it("falls back to code + amount only when last 4 is missing and unambiguous", () => {
    const refund = pos({ ref: "refund", last4: null, amountMinor: -50_000n });
    expect(reconcileCards([refund], [bank({ amountMinor: -50_000n })]).matched).toHaveLength(1);

    const ambiguous = reconcileCards(
      [pos({ ref: "x", last4: null })],
      [bank({ last4: "1111" }), bank({ last4: "2222" })],
    );
    expect(ambiguous.matched).toHaveLength(0);
    expect(ambiguous.unmatchedBank).toHaveLength(2);
  });

  it("always lists an uncertain tender, with the bank line that agrees", () => {
    const r = reconcileCards([pos({ ref: "u", state: "uncertain" })], [bank()]);
    expect(r.matched).toHaveLength(0);
    expect(r.unmatchedBank).toHaveLength(0);
    expect(r.uncertain).toEqual([{ pos: pos({ ref: "u", state: "uncertain" }), bank: bank() }]);
  });

  it("accounts for every row exactly once, and matches every true pair", () => {
    const row = fc.record({
      code: fc.integer({ min: 1, max: 6 }).map((n) => `A${n}`),
      last4: fc.constantFrom("1111", "2222"),
      amount: fc.constantFrom(100n, 200n),
      side: fc.constantFrom("both", "pos", "bank"),
    });
    fc.assert(
      fc.property(fc.array(row, { maxLength: 40 }), (rows) => {
        const toLine = (r: (typeof rows)[number]) => ({
          approvalCode: r.code,
          last4: r.last4,
          amountMinor: r.amount,
        });
        const p = rows
          .filter((r) => r.side !== "bank")
          .map((r, i) => pos({ ref: String(i), ...toLine(r) }));
        const b = rows.filter((r) => r.side !== "pos").map(toLine);
        const out = reconcileCards(p, b);
        const truePairs = rows.filter((r) => r.side === "both").length;
        expect(out.matched.length).toBeGreaterThanOrEqual(truePairs);
        expect(out.matched.length + out.unmatchedPos.length).toBe(p.length);
        expect(out.matched.length + out.unmatchedBank.length).toBe(b.length);
        for (const m of out.matched) {
          expect(toLineOf(m.pos)).toEqual(toLineOf(m.bank));
        }
      }),
    );
  });
});

const toLineOf = (r: PosCardTransaction | BankSettlementLine) => ({
  approvalCode: r.approvalCode,
  last4: r.last4,
  amountMinor: r.amountMinor,
});

describe("settlement report import", () => {
  it("reads the named columns and keeps only the last 4 digits of a card number", () => {
    const r = parseSettlementCsv(
      'Date,Auth Code,Card No,Amount\n2027-01-01,001234,4111 11** **** 4242,"1,250.50"\n2027-01-01,9,,-10.00\n',
    );
    expect(r).toEqual({
      ok: true,
      lines: [
        { approvalCode: "001234", last4: "4242", amountMinor: 125_050n },
        { approvalCode: "9", last4: null, amountMinor: -1_000n },
      ],
    });
  });

  it("rejects the whole file on a bad row, missing columns or no rows", () => {
    expect(parseSettlementCsv("auth code,amount\n1,10.00\n2,abc")).toEqual({
      ok: false,
      reason: "bad_row",
      row: 3,
    });
    expect(parseSettlementCsv("foo,bar\n1,2")).toMatchObject({ reason: "missing_columns" });
    expect(parseSettlementCsv("")).toMatchObject({ reason: "empty" });
  });
});

describe("X/Z report", () => {
  it("totals sales, refunds, voids and no-sales alongside the cash ledger", () => {
    let totals = addSaleToTotals(EMPTY_SALES_TOTALS, {
      grossMinor: 11_800n,
      netMinor: 10_000n,
      taxMinor: 1_800n,
      discountMinor: 500n,
      cashRoundingMinor: 0n,
      tenders: [
        { kind: "card", amountMinor: 1_800n },
        { kind: "cash", amountMinor: 15_000n },
      ],
    });
    totals = addRefundToTotals(totals, {
      kind: "return",
      refunds: [{ kind: "cash", amountMinor: 2_000n }],
    });
    totals = addRefundToTotals(totals, { kind: "reversal", refunds: [] });
    const report = shiftReportToWire(
      buildShiftReport({
        currency: "LKR",
        totals,
        voidsCount: 2,
        movements: [
          cashMovement("float", 5_000n),
          ...saleCashMovements(15_000n, 5_000n),
          cashMovement("refund", 2_000n),
          cashMovement("no_sale", 0n),
        ],
      }),
    );
    expect(report).toMatchObject({
      salesCount: 1,
      grossMinor: 11_800,
      taxMinor: 1_800,
      returnsCount: 1,
      returnsMinor: 2_000,
      reversalsCount: 1,
      voidsCount: 2,
      noSaleCount: 1,
      tenders: [
        { kind: "cash", count: 1, amountMinor: 15_000 },
        { kind: "card", count: 1, amountMinor: 1_800 },
      ],
      cash: { expectedMinor: 13_000 },
    });
  });
});
