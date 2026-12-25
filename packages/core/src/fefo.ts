/**
 * FEFO (First-Expiry-First-Out) batch allocation (T18; ADR-0008 — rules that must
 * agree offline and online live in `@comdigit/core`, pure and IO-free). Given the
 * batch-level stock of one variant at one location and a quantity to issue, decide
 * which batches to draw from and how much from each, earliest-expiry first. The
 * POS runs this offline against its last-synced batch levels and the server runs
 * it on sync re-allocation (sync-protocol C6); both must reach the same answer, so
 * the decision is defined once here and property-tested.
 *
 * All quantity maths is on `bigint` thousandths (`qty_milli`, see qty.ts); money
 * (batch MRP overrides) is `bigint` minor units (see money.ts). No float ever
 * touches an allocation. Expiry dates are ISO calendar days (`YYYY-MM-DD`), whose
 * lexicographic order is their chronological order.
 */

/** A batch's on-hand stock at one location, as input to allocation. */
export interface BatchStock {
  /** The batch (lot) id. */
  readonly batchId: string;
  /** Expiry as an ISO calendar day (`YYYY-MM-DD`), or null for a batch with no expiry. */
  readonly expiry: string | null;
  /** On-hand quantity available to allocate, in milli units (≥ 0). */
  readonly availableMilli: bigint;
}

/** One line of a FEFO allocation: draw `qtyMilli` from `batchId`. */
export interface FefoLine {
  readonly batchId: string;
  readonly qtyMilli: bigint;
}

/** The outcome of a FEFO allocation. */
export interface FefoResult {
  /** The batches to draw from, earliest-expiry first; only batches with a positive draw. */
  readonly lines: readonly FefoLine[];
  /** Total allocated across all lines, in milli units. */
  readonly allocatedMilli: bigint;
  /** Unmet demand (required − allocated), in milli units; > 0 when stock is insufficient. */
  readonly shortfallMilli: bigint;
}

/** Options for an allocation. */
export interface FefoOptions {
  /** Today, as an ISO calendar day (`YYYY-MM-DD`) in the tenant's timezone. */
  readonly asOf: string;
  /**
   * Refuse to allocate expired batches. Pharmacy is always `true` (PH-4); retail
   * is configurable (`batches-expiry.blockExpiredSale`). Defaults to `true` — the
   * safe default is never to issue expired stock.
   */
  readonly blockExpired?: boolean;
}

/**
 * Is a batch expired as of a given day? A batch with no expiry never expires. The
 * expiry date is the **last good day**: a batch is expired only once the date is
 * strictly in the past, so stock may still be issued on its expiry date itself.
 */
export function isBatchExpired(expiry: string | null, asOf: string): boolean {
  return expiry !== null && expiry < asOf;
}

/**
 * FEFO ordering of two batches: earliest expiry first; a batch with no expiry
 * sorts after every dated batch (it is drawn last); ties break by `batchId` so the
 * order is total and the allocation is deterministic across runtimes.
 */
export function compareFefo(a: BatchStock, b: BatchStock): number {
  if (a.expiry !== b.expiry) {
    if (a.expiry === null) return 1;
    if (b.expiry === null) return -1;
    return a.expiry < b.expiry ? -1 : 1;
  }
  if (a.batchId === b.batchId) return 0;
  return a.batchId < b.batchId ? -1 : 1;
}

/** The batches in FEFO order (a new array; the input is not mutated). */
export function sortFefo(batches: readonly BatchStock[]): BatchStock[] {
  return [...batches].sort(compareFefo);
}

/**
 * Allocate `requiredMilli` across batches, earliest-expiry first. Expired batches
 * are skipped entirely when `blockExpired` (the default), so under pharmacy rules
 * no expired stock is ever drawn. Batches with no positive on-hand contribute
 * nothing. Allocation stops when demand is met; any remainder is reported as the
 * shortfall (the caller decides whether that is an oversell to flag or a hard
 * stop). A zero requirement allocates nothing.
 *
 * The result is a pure function of its inputs: the same batch levels and options
 * always yield the same lines in the same order, so a terminal and the server
 * agree. `requiredMilli` must be ≥ 0.
 */
export function allocateFefo(
  batches: readonly BatchStock[],
  requiredMilli: bigint,
  opts: FefoOptions,
): FefoResult {
  if (requiredMilli < 0n) throw new RangeError("requiredMilli must be ≥ 0");
  const blockExpired = opts.blockExpired ?? true;

  const lines: FefoLine[] = [];
  let remaining = requiredMilli;
  let allocated = 0n;

  for (const batch of sortFefo(batches)) {
    if (remaining <= 0n) break;
    if (batch.availableMilli <= 0n) continue;
    if (blockExpired && isBatchExpired(batch.expiry, opts.asOf)) continue;

    const take = batch.availableMilli < remaining ? batch.availableMilli : remaining;
    lines.push({ batchId: batch.batchId, qtyMilli: take });
    allocated += take;
    remaining -= take;
  }

  return { lines, allocatedMilli: allocated, shortfallMilli: requiredMilli - allocated };
}

/**
 * The MRP ceiling that applies to a line from a given batch (PH-2): a batch's own
 * MRP override wins over the product MRP when the packs differ in price, otherwise
 * the product MRP applies. `null` means no cap. Minor units.
 */
export function effectiveMrpMinor(
  productMrpMinor: bigint | null,
  batchMrpOverrideMinor: bigint | null,
): bigint | null {
  return batchMrpOverrideMinor ?? productMrpMinor;
}
