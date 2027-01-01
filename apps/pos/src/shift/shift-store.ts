/**
 * The terminal's shift (T25): its state, and the `shift.*` commands it sends.
 *
 * The state is a fold over the commands the terminal commits, so the drawer and the
 * Z come from exactly what the server will ingest, and replaying the journal after a
 * crash rebuilds the same shift. The arithmetic lives in `@comdigit/core`, which the
 * server re-runs on `shift.close` (sync-protocol §1.4). No IO, no DOM.
 */

import type {
  CardSettlementInput,
  ShiftCashMovementPayload,
  ShiftClosePayload,
  ShiftOpenPayload,
} from "@comdigit/contracts";
import {
  addRefundToTotals,
  addSaleToTotals,
  type BankSettlementLine,
  buildShiftReport,
  type CardReconciliation,
  type CashMovement,
  cashMovement,
  cashVariance,
  countedCash,
  type DenominationCount,
  EMPTY_SALES_TOTALS,
  type PosCardTransaction,
  reconcileCards,
  type ShiftReport,
  type ShiftSalesTotals,
  saleCashMovements,
  shiftReportToWire,
} from "@comdigit/core";
import type { SaleCompleteCommand } from "../pay/pay-store.js";
import type { ReturnCompleteCommand, SaleReverseCommand } from "../sell/returns.js";

interface Command<T extends string, P> {
  readonly commandId: string;
  readonly type: T;
  readonly occurredAt: string;
  readonly payload: P;
}

export type ShiftOpenCommand = Command<"shift.open", ShiftOpenPayload>;
export type ShiftCashCommand = Command<"shift.cash_movement", ShiftCashMovementPayload>;
export type ShiftCloseCommand = Command<"shift.close", ShiftClosePayload>;
export type ShiftCommand = ShiftOpenCommand | ShiftCashCommand | ShiftCloseCommand;

/** Everything that changes a shift. A voided cart never becomes a command. */
export type ShiftEntry =
  | ShiftCommand
  | SaleCompleteCommand
  | SaleReverseCommand
  | ReturnCompleteCommand
  | { readonly type: "cart.voided" };

export interface OpenShift {
  readonly shiftId: string;
  readonly terminalId: string;
  readonly businessDate: string;
  readonly currency: string;
  readonly openedAt: string;
  readonly openedBy: string;
  readonly movements: readonly CashMovement[];
  readonly totals: ShiftSalesTotals;
  readonly cards: readonly PosCardTransaction[];
  readonly voidsCount: number;
}

/** A closed shift as the terminal shows and prints it. */
export interface ClosedShift {
  readonly shift: OpenShift;
  readonly closedAt: string;
  readonly closedBy: string;
  readonly report: ShiftReport;
  readonly countedMinor: bigint;
  readonly varianceMinor: bigint;
  /** Null when no bank report was entered. */
  readonly cards: CardReconciliation<PosCardTransaction, BankSettlementLine> | null;
}

const sumCash = (rows: readonly { kind: string; amountMinor: number }[]): bigint =>
  rows.reduce((acc, r) => (r.kind === "cash" ? acc + BigInt(r.amountMinor) : acc), 0n);

const toFact = <K extends string>(r: { kind: K; amountMinor: number }) => ({
  kind: r.kind,
  amountMinor: BigInt(r.amountMinor),
});

function applySale(s: OpenShift, cmd: SaleCompleteCommand): OpenShift {
  const p = cmd.payload;
  const t = p.totals;
  const taken = p.tenders.filter((x) => x.card?.state !== "voided");
  return {
    ...s,
    movements: [
      ...s.movements,
      ...saleCashMovements(sumCash(p.tenders), BigInt(Math.max(0, t.changeMinor))),
    ],
    totals: addSaleToTotals(s.totals, {
      grossMinor: BigInt(t.totalMinor),
      netMinor: BigInt(t.netMinor),
      taxMinor: BigInt(t.taxTotalMinor),
      discountMinor: BigInt(t.lineDiscountMinor + t.orderDiscountMinor),
      cashRoundingMinor: BigInt(t.cashRoundingMinor),
      tenders: taken.map(toFact),
    }),
    cards: [
      ...s.cards,
      ...p.tenders.flatMap((x, i) =>
        x.kind === "card" && x.card
          ? [
              {
                ref: `${p.saleId}:${i}`,
                approvalCode: x.card.approvalCode ?? null,
                last4: x.card.last4 ?? null,
                amountMinor: BigInt(x.amountMinor),
                state: x.card.state,
              },
            ]
          : [],
      ),
    ],
  };
}

function applyRefund(s: OpenShift, cmd: SaleReverseCommand | ReturnCompleteCommand): OpenShift {
  const { refunds, saleId } = cmd.payload;
  const cash = sumCash(refunds);
  return {
    ...s,
    movements: cash > 0n ? [...s.movements, cashMovement("refund", cash)] : s.movements,
    totals: addRefundToTotals(s.totals, {
      kind: cmd.type === "sale.reverse" ? "reversal" : "return",
      refunds: refunds.map(toFact),
    }),
    cards: [
      ...s.cards,
      ...refunds.flatMap((r, i) =>
        r.kind === "card"
          ? [
              {
                ref: `${saleId}:${i}`,
                approvalCode: r.cardReference ?? null,
                last4: null,
                amountMinor: -BigInt(r.amountMinor),
                state: "approved" as const,
              },
            ]
          : [],
      ),
    ],
  };
}

/** Apply one entry. An entry for another shift, or with none open, changes nothing. */
export function foldShift(shift: OpenShift | null, entry: ShiftEntry): OpenShift | null {
  if (entry.type === "shift.open") {
    const p = entry.payload;
    return {
      shiftId: p.shiftId,
      terminalId: p.terminalId,
      businessDate: p.businessDate,
      currency: p.currency,
      openedAt: p.openedAt,
      openedBy: p.openedBy,
      movements: [cashMovement("float", BigInt(p.floatMinor))],
      totals: EMPTY_SALES_TOTALS,
      cards: [],
      voidsCount: 0,
    };
  }
  if (!shift) return null;
  if (entry.type === "cart.voided") return { ...shift, voidsCount: shift.voidsCount + 1 };
  if (entry.payload.shiftId !== shift.shiftId) return shift;
  switch (entry.type) {
    case "sale.complete":
      return applySale(shift, entry);
    case "sale.reverse":
    case "return.complete":
      return applyRefund(shift, entry);
    case "shift.cash_movement": {
      const { kind, amountMinor } = entry.payload;
      return { ...shift, movements: [...shift.movements, cashMovement(kind, BigInt(amountMinor))] };
    }
    case "shift.close":
      return null;
  }
}

/** The X report of an open shift. It shows the expected cash: never on a blind close. */
export function shiftReport(shift: OpenShift): ShiftReport {
  return buildShiftReport({
    currency: shift.currency,
    totals: shift.totals,
    movements: shift.movements,
    voidsCount: shift.voidsCount,
  });
}

export interface ShiftState {
  readonly open: OpenShift | null;
  /** Kept for a Z reprint until the next close. */
  readonly lastClosed: ClosedShift | null;
}

/** The shift held by the terminal, subscribable by React. */
export class ShiftStore {
  private state: ShiftState;
  private readonly listeners = new Set<() => void>();

  /** `journal`: the entries committed since the last open, replayed on start-up. */
  constructor(journal: readonly ShiftEntry[] = []) {
    this.state = { open: journal.reduce(foldShift, null), lastClosed: null };
  }

  getState = (): ShiftState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Record an entry once it has been durably committed. */
  apply(entry: ShiftEntry): void {
    this.set({ ...this.state, open: foldShift(this.state.open, entry) });
  }

  close(command: ShiftCloseCommand, closed: ClosedShift): void {
    this.set({ open: foldShift(this.state.open, command), lastClosed: closed });
  }

  private set(state: ShiftState): void {
    this.state = state;
    for (const l of this.listeners) l();
  }
}

// --- Command builders --------------------------------------------------------

export function buildShiftOpen(args: {
  commandId: string;
  shiftId: string;
  terminalId: string;
  businessDate: string;
  floatMinor: number;
  currency: string;
  openedBy: string;
  at: string;
}): ShiftOpenCommand {
  const { commandId, at, ...rest } = args;
  return {
    commandId,
    type: "shift.open",
    occurredAt: at,
    payload: { ...rest, openedAt: at },
  };
}

export type CashEntryKind = ShiftCashMovementPayload["kind"];

export function buildCashMovement(args: {
  commandId: string;
  shift: OpenShift;
  kind: CashEntryKind;
  amountMinor: number;
  reason?: string;
  actorId: string;
  authorisedBy: string | null;
  at: string;
}): ShiftCashCommand {
  return {
    commandId: args.commandId,
    type: "shift.cash_movement",
    occurredAt: args.at,
    payload: {
      shiftId: args.shift.shiftId,
      terminalId: args.shift.terminalId,
      kind: args.kind,
      amountMinor: args.amountMinor,
      ...(args.reason ? { reason: args.reason } : {}),
      actorId: args.actorId,
      ...(args.authorisedBy ? { authorisedBy: args.authorisedBy } : {}),
      occurredAt: args.at,
    },
  };
}

/** Build the close from the blind count: only here are count and expectation compared. */
export function buildShiftClose(args: {
  commandId: string;
  shift: OpenShift;
  counts: readonly DenominationCount[];
  settlement: CardSettlementInput | null;
  closedBy: string;
  authorisedBy: string | null;
  at: string;
}): { command: ShiftCloseCommand; closed: ClosedShift } {
  const { shift, settlement } = args;
  const counts = args.counts.filter((c) => c.quantity > 0);
  const report = shiftReport(shift);
  const countedMinor = countedCash(counts);
  const bank = settlement?.lines.map(
    (l): BankSettlementLine => ({
      approvalCode: l.approvalCode,
      last4: l.last4 ?? null,
      amountMinor: BigInt(l.amountMinor),
    }),
  );
  return {
    command: {
      commandId: args.commandId,
      type: "shift.close",
      occurredAt: args.at,
      payload: {
        shiftId: shift.shiftId,
        terminalId: shift.terminalId,
        closedAt: args.at,
        closedBy: args.closedBy,
        ...(args.authorisedBy ? { authorisedBy: args.authorisedBy } : {}),
        counts: [...counts],
        countedMinor: Number(countedMinor),
        declared: shiftReportToWire(report),
        ...(settlement ? { settlement } : {}),
      },
    },
    closed: {
      shift,
      closedAt: args.at,
      closedBy: args.closedBy,
      report,
      countedMinor,
      varianceMinor: cashVariance(countedMinor, report.cash.expectedMinor),
      cards: bank ? reconcileCards(shift.cards, bank) : null,
    },
  };
}
