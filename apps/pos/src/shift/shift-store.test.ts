import { type SaleCompletePayload, ShiftClosePayload, ShiftOpenPayload } from "@comdigit/contracts";
import { describe, expect, it } from "vitest";
import type { SaleCompleteCommand } from "../pay/pay-store.js";
import type { ReturnCompleteCommand } from "../sell/returns.js";
import {
  buildCashMovement,
  buildShiftClose,
  type OpenShift,
  type ShiftEntry,
  ShiftStore,
  shiftReport,
} from "./shift-store.js";
import { openCommand, TEST_SHIFT_ID, TEST_TERMINAL_ID } from "./test-fixtures.js";

const AT = "2026-12-31T05:00:00.000Z";
let n = 0;
const id = (): string => `01900000-0000-7000-8000-${String(++n).padStart(12, "0")}`;

function sale(
  tenders: SaleCompletePayload["tenders"],
  changeMinor = 0,
  shiftId = TEST_SHIFT_ID,
): SaleCompleteCommand {
  const paid = tenders.reduce((acc, t) => acc + t.amountMinor, 0) - changeMinor;
  const totals = {
    subtotalMinor: paid,
    lineDiscountMinor: 0,
    orderDiscountMinor: 0,
    netMinor: paid,
    taxTotalMinor: 0,
    totalMinor: paid,
    cashRoundingMinor: 0,
    payableMinor: paid,
    changeMinor,
    loyaltyEarned: 0,
    loyaltyRedeemed: 0,
  };
  const payload = { saleId: id(), shiftId, tenders, totals } as unknown as SaleCompletePayload;
  return { commandId: id(), type: "sale.complete", occurredAt: AT, payload };
}

const refund = (amountMinor: number): ReturnCompleteCommand => ({
  commandId: id(),
  type: "return.complete",
  occurredAt: AT,
  payload: {
    saleId: id(),
    shiftId: TEST_SHIFT_ID,
    refunds: [{ kind: "cash", amountMinor }],
  } as unknown as ReturnCompleteCommand["payload"],
});

const open = (store: ShiftStore): OpenShift => {
  const shift = store.getState().open;
  if (!shift) throw new Error("no open shift");
  return shift;
};

function journal(): ShiftEntry[] {
  const shift = open(new ShiftStore([openCommand()]));
  const cash = (kind: "paid_in" | "paid_out" | "no_sale", amountMinor: number): ShiftEntry =>
    buildCashMovement({
      commandId: id(),
      shift,
      kind,
      amountMinor,
      reason: "r",
      actorId: "cashier-1",
      authorisedBy: "mgr-1",
      at: AT,
    });
  return [
    openCommand(),
    sale([{ kind: "cash", amountMinor: 60_000 }], 10_000),
    sale([
      {
        kind: "card",
        amountMinor: 30_000,
        card: { approvalCode: "A1", last4: "1111", state: "approved" },
      },
      { kind: "cash", amountMinor: 5_000 },
    ]),
    refund(20_000),
    cash("paid_in", 7_000),
    cash("paid_out", 2_000),
    cash("no_sale", 0),
    { type: "cart.voided" },
  ];
}

describe("shift fold", () => {
  it("derives the drawer and the report from the committed commands", () => {
    const report = shiftReport(open(new ShiftStore(journal())));
    expect(report.cash.expectedMinor).toBe(
      100_000n + 65_000n - 10_000n - 20_000n + 7_000n - 2_000n,
    );
    expect(report).toMatchObject({
      salesCount: 2,
      grossMinor: 85_000n,
      returnsCount: 1,
      voidsCount: 1,
      noSaleCount: 1,
    });
  });

  it("rebuilds the same shift from the journal after a restart", () => {
    const entries = journal();
    const live = new ShiftStore();
    for (const entry of entries) live.apply(entry);
    expect(new ShiftStore(entries).getState().open).toEqual(live.getState().open);
  });

  it("ignores a command of another shift", () => {
    const store = new ShiftStore([openCommand()]);
    store.apply(sale([{ kind: "cash", amountMinor: 999 }], 0, id()));
    expect(shiftReport(open(store)).salesCount).toBe(0);
  });
});

describe("close", () => {
  it("builds a valid command, matches the cards and frees the terminal", () => {
    const store = new ShiftStore(journal());
    const { command, closed } = buildShiftClose({
      commandId: id(),
      shift: open(store),
      counts: [
        { denominationMinor: 100_000, quantity: 1 },
        { denominationMinor: 10_000, quantity: 3 },
        { denominationMinor: 100, quantity: 0 },
      ],
      settlement: {
        source: "manual",
        reportedMinor: 30_000,
        lines: [{ approvalCode: "a1", last4: "1111", amountMinor: 30_000 }],
      },
      closedBy: "cashier-1",
      authorisedBy: null,
      at: AT,
    });
    expect(() => ShiftClosePayload.parse(command.payload)).not.toThrow();
    expect(command.payload).toMatchObject({
      shiftId: TEST_SHIFT_ID,
      terminalId: TEST_TERMINAL_ID,
      countedMinor: 130_000,
    });
    expect(command.payload.counts).toHaveLength(2);
    expect(closed.varianceMinor).toBe(-10_000n);
    expect(closed.cards?.matched).toHaveLength(1);

    store.close(command, closed);
    expect(store.getState()).toEqual({ open: null, lastClosed: closed });
  });

  it("opens with a payload the server accepts", () => {
    expect(() => ShiftOpenPayload.parse(openCommand().payload)).not.toThrow();
  });
});
