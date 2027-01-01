/**
 * X and Z report figures (T25). One fold over a shift's facts, used by the
 * terminal for its own X/Z and by the server for the Z it freezes at close. Pure.
 */

import type { TenderKind } from "../payments/tender.js";
import { type CashMovement, type CashSummary, summariseCash } from "./cash.js";

export interface TenderTotal<N = bigint> {
  readonly kind: TenderKind;
  readonly count: number;
  readonly amountMinor: N;
}

/** The figures of an X (mid-shift) or Z (close) report. */
export interface ShiftReport<N = bigint> {
  readonly currency: string;
  readonly salesCount: number;
  /** Sales including tax, before cash rounding. */
  readonly grossMinor: N;
  readonly netMinor: N;
  readonly taxMinor: N;
  readonly discountMinor: N;
  readonly cashRoundingMinor: N;
  readonly tenders: TenderTotal<N>[];
  readonly refundTenders: TenderTotal<N>[];
  readonly returnsCount: number;
  readonly returnsMinor: N;
  readonly reversalsCount: number;
  readonly reversalsMinor: N;
  /** Carts voided before payment (known only to the terminal). */
  readonly voidsCount: number;
  readonly noSaleCount: number;
  readonly cash: CashSummary<N>;
}

/** Everything in the report except what the cash ledger supplies. */
export type ShiftSalesTotals<N = bigint> = Omit<
  ShiftReport<N>,
  "currency" | "voidsCount" | "noSaleCount" | "cash"
>;

export const EMPTY_SALES_TOTALS: ShiftSalesTotals = {
  salesCount: 0,
  grossMinor: 0n,
  netMinor: 0n,
  taxMinor: 0n,
  discountMinor: 0n,
  cashRoundingMinor: 0n,
  tenders: [],
  refundTenders: [],
  returnsCount: 0,
  returnsMinor: 0n,
  reversalsCount: 0,
  reversalsMinor: 0n,
};

type TenderFact = { readonly kind: TenderKind; readonly amountMinor: bigint };

export interface ShiftSaleFact {
  readonly grossMinor: bigint;
  readonly netMinor: bigint;
  readonly taxMinor: bigint;
  readonly discountMinor: bigint;
  readonly cashRoundingMinor: bigint;
  readonly tenders: readonly TenderFact[];
}

export interface ShiftRefundFact {
  readonly kind: "return" | "reversal";
  readonly refunds: readonly TenderFact[];
}

const TENDER_ORDER: readonly TenderKind[] = ["cash", "card", "qr", "bank", "account", "loyalty"];

function addTenders(totals: readonly TenderTotal[], facts: readonly TenderFact[]): TenderTotal[] {
  const byKind = new Map(totals.map((t) => [t.kind, t]));
  for (const f of facts) {
    const prev = byKind.get(f.kind);
    byKind.set(f.kind, {
      kind: f.kind,
      count: (prev?.count ?? 0) + 1,
      amountMinor: (prev?.amountMinor ?? 0n) + f.amountMinor,
    });
  }
  return TENDER_ORDER.flatMap((k) => byKind.get(k) ?? []);
}

export function addSaleToTotals(t: ShiftSalesTotals, s: ShiftSaleFact): ShiftSalesTotals {
  return {
    ...t,
    salesCount: t.salesCount + 1,
    grossMinor: t.grossMinor + s.grossMinor,
    netMinor: t.netMinor + s.netMinor,
    taxMinor: t.taxMinor + s.taxMinor,
    discountMinor: t.discountMinor + s.discountMinor,
    cashRoundingMinor: t.cashRoundingMinor + s.cashRoundingMinor,
    tenders: addTenders(t.tenders, s.tenders),
  };
}

export function addRefundToTotals(t: ShiftSalesTotals, r: ShiftRefundFact): ShiftSalesTotals {
  const paid = r.refunds.reduce((acc, f) => acc + f.amountMinor, 0n);
  const isReturn = r.kind === "return";
  return {
    ...t,
    refundTenders: addTenders(t.refundTenders, r.refunds),
    returnsCount: t.returnsCount + (isReturn ? 1 : 0),
    returnsMinor: t.returnsMinor + (isReturn ? paid : 0n),
    reversalsCount: t.reversalsCount + (isReturn ? 0 : 1),
    reversalsMinor: t.reversalsMinor + (isReturn ? 0n : paid),
  };
}

export function buildShiftReport(input: {
  readonly currency: string;
  readonly totals: ShiftSalesTotals;
  readonly movements: readonly CashMovement[];
  readonly voidsCount: number;
}): ShiftReport {
  return {
    currency: input.currency,
    ...input.totals,
    voidsCount: input.voidsCount,
    noSaleCount: input.movements.filter((m) => m.kind === "no_sale").length,
    cash: summariseCash(input.movements),
  };
}

/** The JSON-safe form (integer minor units as numbers) for commands and storage. */
export function shiftReportToWire(r: ShiftReport): ShiftReport<number> {
  const tenders = (rows: readonly TenderTotal[]): TenderTotal<number>[] =>
    rows.map((t) => ({ kind: t.kind, count: t.count, amountMinor: wire(t.amountMinor) }));
  return {
    currency: r.currency,
    salesCount: r.salesCount,
    grossMinor: wire(r.grossMinor),
    netMinor: wire(r.netMinor),
    taxMinor: wire(r.taxMinor),
    discountMinor: wire(r.discountMinor),
    cashRoundingMinor: wire(r.cashRoundingMinor),
    tenders: tenders(r.tenders),
    refundTenders: tenders(r.refundTenders),
    returnsCount: r.returnsCount,
    returnsMinor: wire(r.returnsMinor),
    reversalsCount: r.reversalsCount,
    reversalsMinor: wire(r.reversalsMinor),
    voidsCount: r.voidsCount,
    noSaleCount: r.noSaleCount,
    cash: {
      floatMinor: wire(r.cash.floatMinor),
      salesMinor: wire(r.cash.salesMinor),
      changeMinor: wire(r.cash.changeMinor),
      refundsMinor: wire(r.cash.refundsMinor),
      paidInMinor: wire(r.cash.paidInMinor),
      paidOutMinor: wire(r.cash.paidOutMinor),
      expectedMinor: wire(r.cash.expectedMinor),
    },
  };
}

function wire(minor: bigint): number {
  const n = Number(minor);
  if (!Number.isSafeInteger(n)) throw new RangeError("Amount is too large to send as JSON.");
  return n;
}
