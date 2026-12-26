/**
 * Stock transfers between locations (T19; ADR-0008 — logic that must agree offline
 * and online lives in `@comdigit/core`, pure and IO-free). A transfer moves stock
 * from a source location to a destination through an **in-transit** state: when it
 * is sent, the stock leaves the source (`transfer_out`); when it is received, the
 * accepted quantity arrives at the destination (`transfer_in`). Anything sent that
 * never arrives is a **discrepancy** (lost in transit) recorded with a reason.
 *
 * This module defines the per-line quantity arithmetic once so the API, the POS and
 * the tests agree. All quantities are `bigint` thousandths (`qty_milli`, see qty.ts);
 * no float ever touches a transfer.
 *
 * **The invariant (acceptance): a transfer never loses stock.** Everything that left
 * the source is accounted for — still in transit, or received, or a recorded
 * discrepancy: `sent === inTransit + received + discrepancy`.
 */

/** The dispatched/accepted quantities of one transfer line, in milli units. */
export interface TransferLineQty {
  /** Quantity dispatched from the source (`transfer_out` magnitude), ≥ 0. */
  readonly sentMilli: bigint;
  /** Quantity accepted at the destination so far (`transfer_in` total), ≥ 0. */
  readonly receivedMilli: bigint;
}

/**
 * Quantity still in transit: dispatched but not yet received. While a transfer is
 * open this is legitimately > 0; once it is closed, any remainder is a discrepancy
 * (see {@link transferDiscrepancyMilli}). Never negative for a well-formed line.
 */
export function transferInTransitMilli(line: TransferLineQty): bigint {
  return line.sentMilli - line.receivedMilli;
}

/**
 * The discrepancy of a **closed** transfer line: the quantity that was sent but
 * never received (lost in transit). Zero for a fully received line. On a closed
 * transfer this quantity must carry a reason (acceptance: a partial receipt records
 * a discrepancy and requires a reason).
 */
export function transferDiscrepancyMilli(line: TransferLineQty): bigint {
  const inTransit = transferInTransitMilli(line);
  return inTransit > 0n ? inTransit : 0n;
}

/** Whether a received quantity is short of what was sent (needs a reason on close). */
export function transferLineHasDiscrepancy(line: TransferLineQty): boolean {
  return transferInTransitMilli(line) !== 0n;
}

/**
 * The balance invariant for a transfer line: nothing is created or lost. Everything
 * dispatched is either still in transit or received, and no quantity is negative or
 * received-but-never-sent.
 *
 *   `sent === inTransit + received`, with `sent, received, inTransit ≥ 0`.
 *
 * Property-tested across random send/receive sequences so a terminal and the server
 * can never disagree on whether a transfer balances.
 */
export function transferLineBalances(line: TransferLineQty): boolean {
  if (line.sentMilli < 0n || line.receivedMilli < 0n) return false;
  const inTransit = transferInTransitMilli(line);
  if (inTransit < 0n) return false;
  return line.sentMilli === inTransit + line.receivedMilli;
}

/** The additional quantity a receipt may still accept on a line (cannot exceed sent). */
export function receivableMilli(line: TransferLineQty): bigint {
  const remaining = transferInTransitMilli(line);
  return remaining > 0n ? remaining : 0n;
}

/**
 * Validate a proposed receipt of `receiveMilli` more units on a line. A receipt
 * must be > 0 and cannot accept more than is still in transit (you cannot receive
 * stock that was never sent). Returns the new received total.
 */
export function applyReceipt(line: TransferLineQty, receiveMilli: bigint): TransferLineQty {
  if (receiveMilli <= 0n) throw new RangeError("receive quantity must be > 0");
  if (receiveMilli > receivableMilli(line)) {
    throw new RangeError("cannot receive more than is in transit");
  }
  return { sentMilli: line.sentMilli, receivedMilli: line.receivedMilli + receiveMilli };
}
