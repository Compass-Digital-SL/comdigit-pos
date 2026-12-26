/**
 * Stock-take (stock-count) arithmetic (T19; ADR-0008 — logic that must agree
 * offline and online lives in `@comdigit/core`, pure and IO-free). A stock-take
 * **freezes** an expected quantity per counted line (a snapshot of the level at
 * freeze time), counters tally the physical units, and the **variance** is the
 * counted quantity minus the frozen snapshot. Approving the count posts a
 * `count_variance` movement of exactly that variance.
 *
 * All quantities are `bigint` thousandths (`qty_milli`, see qty.ts); no float ever
 * touches a count.
 *
 * **Sales during a count (acceptance).** The variance is measured against the
 * **frozen snapshot**, never the live level. If sales reduce the level between the
 * freeze and the approval, applying the variance (`counted − snapshot`) on top of
 * the current level still lands correctly: snapshot `S`, counted `C`, sales `D`
 * after the freeze give a current level `S − D`; the posted variance `C − S` brings
 * it to `C − D` — the counted stock less the sales that happened after counting.
 * So legitimate sales are preserved and only the true shrinkage is corrected.
 */

/**
 * The variance of a counted line: counted physical quantity minus the frozen
 * snapshot (expected). Positive = found more than expected (overage); negative =
 * shrinkage. This is exactly the delta posted as a `count_variance` movement on
 * approval.
 */
export function countVarianceMilli(countedMilli: bigint, snapshotMilli: bigint): bigint {
  return countedMilli - snapshotMilli;
}

/** Whether a counted line differs from its snapshot (i.e. has a non-zero variance). */
export function hasVariance(countedMilli: bigint, snapshotMilli: bigint): boolean {
  return countVarianceMilli(countedMilli, snapshotMilli) !== 0n;
}

/**
 * Merge the tallies of several counters for one line into a single counted
 * quantity. Counting is additive — each scan is `+1` unit and each counter
 * contributes its own tally — so the merged count is the sum of all tallies,
 * independent of the order the counters are merged in (property-tested).
 */
export function mergeCounterTallies(talliesMilli: readonly bigint[]): bigint {
  let total = 0n;
  for (const t of talliesMilli) total += t;
  return total;
}

/** A per-line count result ready to be turned into an approval movement. */
export interface CountLineVariance {
  readonly variantId: string;
  readonly locationId: string;
  readonly batchId: string | null;
  readonly snapshotMilli: bigint;
  readonly countedMilli: bigint;
  readonly varianceMilli: bigint;
}

/**
 * Build the variance report for a set of counted lines. Each line's variance is
 * `counted − snapshot`; a line whose snapshot equals its count has a zero variance
 * and contributes no movement on approval. Pure: the same lines always yield the
 * same report.
 */
export function buildVarianceReport(
  lines: readonly {
    variantId: string;
    locationId: string;
    batchId?: string | null;
    snapshotMilli: bigint;
    countedMilli: bigint;
  }[],
): CountLineVariance[] {
  return lines.map((l) => ({
    variantId: l.variantId,
    locationId: l.locationId,
    batchId: l.batchId ?? null,
    snapshotMilli: l.snapshotMilli,
    countedMilli: l.countedMilli,
    varianceMilli: countVarianceMilli(l.countedMilli, l.snapshotMilli),
  }));
}
