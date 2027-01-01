/**
 * End-of-day card reconciliation (T25, ADR-0011 §4). Matches the card tenders a
 * shift took against the bank machine's settlement report, transaction by
 * transaction, on **approval code + amount + last 4 digits**. Runs on the terminal
 * (offline, at close) and again on the server, which keeps its own result. Pure.
 */

import { parseCsv } from "../csv.js";
import { parseFixedToMinor } from "../import.js";

/** A card transaction the POS recorded. Refunds carry a negative amount. */
export interface PosCardTransaction {
  /** Stable reference (card-tender or refund-tender id). */
  readonly ref: string;
  readonly approvalCode: string | null;
  readonly last4: string | null;
  readonly amountMinor: bigint;
  readonly state: "approved" | "uncertain" | "voided";
}

/** A line of the bank machine's settlement report. Refunds are negative. */
export interface BankSettlementLine {
  readonly approvalCode: string;
  readonly last4: string | null;
  readonly amountMinor: bigint;
}

export interface CardMatch<P extends PosCardTransaction, B extends BankSettlementLine> {
  readonly pos: P;
  readonly bank: B;
}

export interface CardReconciliation<P extends PosCardTransaction, B extends BankSettlementLine> {
  readonly matched: readonly CardMatch<P, B>[];
  /** On the POS, not on the bank report. */
  readonly unmatchedPos: readonly P[];
  /** On the bank report, not on the POS. */
  readonly unmatchedBank: readonly B[];
  /** `uncertain` tenders always need a decision, with the bank line if one agrees. */
  readonly uncertain: readonly { readonly pos: P; readonly bank: B | null }[];
  readonly posTotalMinor: bigint;
  readonly bankTotalMinor: bigint;
}

/** Codes are typed from a slip: ignore case, spaces and leading zeros. */
export function normaliseApprovalCode(code: string | null): string {
  const clean = (code ?? "").replace(/\s+/g, "").toUpperCase();
  return clean.replace(/^0+(?=.)/, "");
}

const sum = (rows: readonly { readonly amountMinor: bigint }[]): bigint =>
  rows.reduce((acc, r) => acc + r.amountMinor, 0n);

/**
 * Reconcile a shift's card tenders with the settlement report.
 *
 *  1. Pair on code + amount + last 4. Identical transactions pair one-to-one.
 *  2. Where one side has no last 4 (a refund, or a manager-authorised tender),
 *     pair on code + amount, but only when exactly one candidate exists on each
 *     side. An ambiguous row is listed, never guessed.
 *
 * A `voided` tender was voided on the machine, so it is not expected on the report.
 */
export function reconcileCards<P extends PosCardTransaction, B extends BankSettlementLine>(
  pos: readonly P[],
  bank: readonly B[],
): CardReconciliation<P, B> {
  const live = pos.filter((p) => p.state !== "voided");
  const bankOf = new Map<P, B>();
  const used = new Set<B>();
  const pair = (p: P, b: B): void => {
    bankOf.set(p, b);
    used.add(b);
  };

  const looseKey = (r: P | B): string | null => {
    const code = normaliseApprovalCode(r.approvalCode);
    return code === "" ? null : `${code}|${r.amountMinor}`;
  };
  const exactKey = (r: P | B): string | null => {
    const loose = looseKey(r);
    return loose === null || !r.last4 ? null : `${loose}|${r.last4}`;
  };

  // Approved tenders claim a bank line before uncertain ones.
  const ordered = [
    ...live.filter((p) => p.state === "approved"),
    ...live.filter((p) => p.state === "uncertain"),
  ];

  const exactBank = groupBy(bank, exactKey);
  for (const p of ordered) {
    const key = exactKey(p);
    const hit = key === null ? undefined : exactBank.get(key)?.shift();
    if (hit) pair(p, hit);
  }

  const loosePos = groupBy(
    ordered.filter((p) => !bankOf.has(p)),
    looseKey,
  );
  const looseBank = groupBy(
    bank.filter((b) => !used.has(b)),
    looseKey,
  );
  for (const [key, candidates] of loosePos) {
    const lines = looseBank.get(key) ?? [];
    const [p] = candidates;
    const [b] = lines;
    if (!p || !b || candidates.length !== 1 || lines.length !== 1) continue;
    if (p.last4 && b.last4) continue; // both known and different: not the same card
    pair(p, b);
  }

  return {
    matched: live.flatMap((p) => {
      const b = bankOf.get(p);
      return b && p.state === "approved" ? [{ pos: p, bank: b }] : [];
    }),
    unmatchedPos: live.filter((p) => p.state === "approved" && !bankOf.has(p)),
    unmatchedBank: bank.filter((b) => !used.has(b)),
    uncertain: live
      .filter((p) => p.state === "uncertain")
      .map((p) => ({ pos: p, bank: bankOf.get(p) ?? null })),
    posTotalMinor: sum(live),
    bankTotalMinor: sum(bank),
  };
}

function groupBy<T>(rows: readonly T[], keyOf: (row: T) => string | null): Map<string, T[]> {
  const out = new Map<string, T[]>();
  for (const row of rows) {
    const key = keyOf(row);
    if (key === null) continue;
    const bucket = out.get(key);
    if (bucket) bucket.push(row);
    else out.set(key, [row]);
  }
  return out;
}

// --- Report import -----------------------------------------------------------

export type SettlementParse =
  | { readonly ok: true; readonly lines: readonly BankSettlementLine[] }
  | {
      readonly ok: false;
      readonly reason: "empty" | "missing_columns" | "bad_row" | "too_many_rows";
      /** 1-based source row for `bad_row`. */
      readonly row?: number;
    };

export const MAX_SETTLEMENT_LINES = 2000;

const HEADERS = {
  approvalCode: ["approvalcode", "authcode", "approval", "auth", "authorisationcode", "apprcode"],
  last4: ["last4", "last4digits", "card", "cardnumber", "cardno", "pan"],
  amount: ["amount", "transactionamount", "txnamount", "amountlkr"],
} as const;

/**
 * Parse a settlement report exported as CSV: a header row naming the approval
 * code, amount and (optionally) card columns, then one row per transaction. Only
 * the **last 4 digits** of a card column are ever kept, so a report carrying
 * longer card numbers never puts card data into the POS (ADR-0011, PCI scope).
 * One malformed row rejects the file: a partly-read report would hide variances.
 */
export function parseSettlementCsv(text: string, scale = 2): SettlementParse {
  const grid = parseCsv(text).filter((r) => r.some((c) => c.trim() !== ""));
  const header = grid[0]?.map((h) => h.toLowerCase().replace(/[^a-z0-9]/g, ""));
  if (!header || grid.length < 2) return { ok: false, reason: "empty" };
  if (grid.length - 1 > MAX_SETTLEMENT_LINES) return { ok: false, reason: "too_many_rows" };

  const column = (names: readonly string[]): number => header.findIndex((h) => names.includes(h));
  const codeAt = column(HEADERS.approvalCode);
  const amountAt = column(HEADERS.amount);
  const cardAt = column(HEADERS.last4);
  if (codeAt < 0 || amountAt < 0) return { ok: false, reason: "missing_columns" };

  const lines: BankSettlementLine[] = [];
  for (const [i, cells] of grid.slice(1).entries()) {
    const approvalCode = (cells[codeAt] ?? "").trim();
    const amountMinor = parseFixedToMinor((cells[amountAt] ?? "").replace(/,/g, ""), scale);
    const digits = cardAt < 0 ? "" : (cells[cardAt] ?? "").replace(/\D/g, "");
    if (approvalCode === "" || approvalCode.length > 64 || amountMinor === null) {
      return { ok: false, reason: "bad_row", row: i + 2 };
    }
    lines.push({
      approvalCode,
      last4: digits.length >= 4 ? digits.slice(-4) : null,
      amountMinor,
    });
  }
  return { ok: true, lines };
}
