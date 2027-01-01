/**
 * Shift cash arithmetic (T25): the signed cash-movement ledger, the expected
 * drawer cash derived from it, the denomination count and the variance. The POS
 * (offline) and the server (on `shift.close`) both call this, so the two agree by
 * construction (CLAUDE.md §3). Pure: bigint minor units, no IO, no floats.
 *
 *   expected = float + cash sales − change − refunds + paid in − paid out
 *
 * Every movement stores its **signed** effect on the drawer, so the expected cash
 * is simply the sum of the ledger.
 */

export type CashMovementKind =
  | "float"
  | "sale"
  | "change"
  | "paid_in"
  | "paid_out"
  | "refund"
  | "no_sale";

/** One ledger entry. `amountMinor` is signed: cash into the drawer is positive. */
export interface CashMovement {
  readonly kind: CashMovementKind;
  readonly amountMinor: bigint;
}

/** The drawer effect of each kind: +1 in, −1 out, 0 none (drawer opened only). */
const DIRECTION: Readonly<Record<CashMovementKind, 1n | -1n | 0n>> = {
  float: 1n,
  sale: 1n,
  change: -1n,
  paid_in: 1n,
  paid_out: -1n,
  refund: -1n,
  no_sale: 0n,
};

/** Build a movement from a non-negative magnitude; the kind decides the sign. */
export function cashMovement(kind: CashMovementKind, magnitudeMinor: bigint): CashMovement {
  if (magnitudeMinor < 0n) throw new RangeError("A cash movement magnitude cannot be negative.");
  if (kind === "no_sale" && magnitudeMinor !== 0n) {
    throw new RangeError("A no-sale moves no cash.");
  }
  return { kind, amountMinor: magnitudeMinor * DIRECTION[kind] };
}

/** The cash a completed sale moves: everything tendered in, the change back out. */
export function saleCashMovements(cashTenderedMinor: bigint, changeMinor: bigint): CashMovement[] {
  const out: CashMovement[] = [];
  if (cashTenderedMinor > 0n) out.push(cashMovement("sale", cashTenderedMinor));
  if (changeMinor > 0n) out.push(cashMovement("change", changeMinor));
  return out;
}

/** The ledger totalled by kind. Every figure but `expectedMinor` is a magnitude. */
export interface CashSummary<N = bigint> {
  readonly floatMinor: N;
  readonly salesMinor: N;
  readonly changeMinor: N;
  readonly refundsMinor: N;
  readonly paidInMinor: N;
  readonly paidOutMinor: N;
  /** What the drawer should hold. Never shown before a blind count is submitted. */
  readonly expectedMinor: N;
}

/** Total the ledger by kind and derive the expected drawer cash. */
export function summariseCash(movements: readonly CashMovement[]): CashSummary {
  const net: Record<CashMovementKind, bigint> = {
    float: 0n,
    sale: 0n,
    change: 0n,
    paid_in: 0n,
    paid_out: 0n,
    refund: 0n,
    no_sale: 0n,
  };
  let expected = 0n;
  for (const m of movements) {
    net[m.kind] += m.amountMinor;
    expected += m.amountMinor;
  }
  return {
    floatMinor: net.float,
    salesMinor: net.sale,
    changeMinor: -net.change,
    refundsMinor: -net.refund,
    paidInMinor: net.paid_in,
    paidOutMinor: -net.paid_out,
    expectedMinor: expected,
  };
}

/** A counted denomination: face value in minor units × the number of pieces. */
export interface DenominationCount {
  readonly denominationMinor: number;
  readonly quantity: number;
}

/** Face values (minor units, largest first) offered on the count screen. */
const DENOMINATIONS: Readonly<Record<string, readonly number[]>> = {
  LKR: [500_000, 200_000, 100_000, 50_000, 10_000, 5_000, 2_000, 1_000, 500, 200, 100],
};
const FALLBACK_DENOMINATIONS: readonly number[] = [
  10_000, 5_000, 2_000, 1_000, 500, 200, 100, 50, 20, 10, 5, 1,
];

export function denominationsFor(currency: string): readonly number[] {
  return DENOMINATIONS[currency] ?? FALLBACK_DENOMINATIONS;
}

/** The counted cash (minor units). Throws on a fractional or negative count. */
export function countedCash(counts: readonly DenominationCount[]): bigint {
  let total = 0n;
  for (const c of counts) {
    if (!Number.isSafeInteger(c.quantity) || c.quantity < 0) {
      throw new RangeError("A denomination count must be a whole number of pieces.");
    }
    if (!Number.isSafeInteger(c.denominationMinor) || c.denominationMinor <= 0) {
      throw new RangeError("A denomination must be a positive whole number of minor units.");
    }
    total += BigInt(c.denominationMinor) * BigInt(c.quantity);
  }
  return total;
}

/** Counted − expected: negative is short, positive is over. */
export function cashVariance(countedMinor: bigint, expectedMinor: bigint): bigint {
  return countedMinor - expectedMinor;
}

/** Is a variance (either way) beyond the tolerated amount? */
export function varianceExceeds(varianceMinor: bigint, thresholdMinor: bigint): boolean {
  const magnitude = varianceMinor < 0n ? -varianceMinor : varianceMinor;
  return magnitude > thresholdMinor;
}
