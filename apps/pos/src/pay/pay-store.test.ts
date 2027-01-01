import type { CartTotals } from "@comdigit/core";
import { settle, type Tender } from "@comdigit/core";
import { describe, expect, it } from "vitest";
import type { SaleDraft, SaleLine } from "../sell/types.js";
import {
  addTender,
  buildSaleComplete,
  makeCardTender,
  makeTender,
  paySettlement,
  receiptNumber,
  removeLastTender,
} from "./pay-store.js";

const CUR = "LKR";

function m(minor: bigint) {
  return { minor, currency: CUR };
}

/** A priced two-line cart totalling 350.00 (35 000 minor), no tax. */
function totals(): CartTotals {
  return {
    lines: [],
    subtotal: m(35_000n),
    lineDiscountTotal: m(0n),
    orderDiscountTotal: m(0n),
    net: m(35_000n),
    taxTotal: m(0n),
    taxSummary: [],
    total: m(35_000n),
    cashRounding: m(0n),
    payable: m(35_000n),
    loyaltyPoints: 12n,
    requiresOverride: false,
  };
}

function line(over: Partial<SaleLine> = {}): SaleLine {
  return {
    lineId: "l1",
    variantId: "v1",
    productId: "p1",
    categoryId: null,
    name: "Item",
    unitId: "piece",
    unitLabel: "pc",
    factorMilli: 1000n,
    basePriceMinor: 35_000,
    taxClassId: null,
    mrpMinor: null,
    rxOnly: false,
    serialType: "none",
    batchTracked: false,
    sellByDecimal: false,
    qtyMilli: 1000n,
    serials: [],
    batch: [],
    overrides: [],
    ...over,
  };
}

function draft(over: Partial<SaleDraft> = {}): SaleDraft {
  return { currency: CUR, lines: [line()], ...over };
}

describe("pay-store settlement", () => {
  it("cash over-tender rounds the payable and returns change (cash only)", () => {
    const tenders = [makeTender("t1", "cash", 40_000n, CUR)];
    const s = paySettlement(totals(), tenders, 500); // round to nearest 5.00
    expect(s.payableMinor).toBe(35_000n); // already a multiple of 500
    expect(s.changeMinor).toBe(5_000n);
    expect(s.settled).toBe(true);
    expect(s.remainingMinor).toBe(0n);
  });

  it("a split (card + cash) settles with change only on the cash leg", () => {
    const tenders: Tender[] = [
      makeCardTender("c1", 20_000n, CUR, { state: "approved", approvalCode: "A1", last4: "4242" }),
      makeTender("t2", "cash", 20_000n, CUR),
    ];
    const s = paySettlement(totals(), tenders, 1);
    expect(s.tenderedMinor).toBe(40_000n);
    expect(s.changeMinor).toBe(5_000n); // only the 5 000 cash overpayment
    expect(s.settled).toBe(true);
  });

  it("an uncertain card tender leaves the sale unsettled", () => {
    const tenders = [makeCardTender("c1", 35_000n, CUR, { state: "uncertain" })];
    const s = paySettlement(totals(), tenders, 1);
    expect(s.settled).toBe(false);
  });

  it("removeLastTender drops the most recent tender", () => {
    const list = addTender(
      addTender([], makeTender("a", "cash", 1n, CUR)),
      makeTender("b", "cash", 2n, CUR),
    );
    expect(removeLastTender(list).map((t) => t.id)).toEqual(["a"]);
  });
});

describe("receiptNumber", () => {
  it("formats as prefix-terminal-6digit", () => {
    expect(receiptNumber("MN", "01", 42)).toBe("MN-01-000042");
  });
});

describe("buildSaleComplete", () => {
  it("assembles a sale.complete payload with declared totals and stock splits", () => {
    const d = draft({ lines: [line({ qtyMilli: 2000n, factorMilli: 1000n })] });
    const t = totals();
    const tenders = [makeTender("t1", "cash", 40_000n, CUR)];
    const s = settle(t.total.minor, tenders, 1);
    const cmd = buildSaleComplete({
      saleId: "11111111-1111-7111-8111-111111111111",
      commandId: "22222222-2222-7222-8222-222222222222",
      draft: d,
      totals: t,
      tenders,
      settlement: s,
      terminalId: "33333333-3333-7333-8333-333333333333",
      locationId: "44444444-4444-7444-8444-444444444444",
      receiptNo: "MN-01-000001",
      receiptSeq: 1,
      businessDate: "2026-12-31",
      occurredAt: "2026-12-31T08:00:00.000Z",
      pricingMode: "exclusive",
    });
    expect(cmd.type).toBe("sale.complete");
    expect(cmd.payload.lines).toHaveLength(1);
    expect(cmd.payload.lines[0]?.qtyMilli).toBe(2000);
    expect(cmd.payload.lines[0]?.baseQtyMilli).toBe(2000); // qty × factor / 1000
    expect(cmd.payload.totals.payableMinor).toBe(35_000);
    expect(cmd.payload.totals.changeMinor).toBe(5_000);
    expect(cmd.payload.totals.loyaltyEarned).toBe(12);
    expect(cmd.payload.tenders[0]?.kind).toBe("cash");
  });
});
