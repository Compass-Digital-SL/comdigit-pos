/**
 * Pure sync-protocol domain logic (T20), shared by the server's push processor
 * and reused by the POS client. No IO. Everything here is deterministic so the
 * ordering, dedup and conflict decisions agree wherever they run
 * (docs/architecture/sync-protocol.md §5, CLAUDE.md §3 "logic that must agree
 * offline and online lives in packages/core").
 */

/** Default hold window for an out-of-order gap (sync-protocol §5, C4): 10 min. */
export const DEFAULT_GAP_WINDOW_MS = 10 * 60 * 1000;

/** Clock-skew threshold (sync-protocol C12): > 5 min between occurred and received. */
export const CLOCK_SKEW_THRESHOLD_MS = 5 * 60 * 1000;

/** What should happen to one command's sequence number in a push batch. */
export type SeqDecision = "duplicate" | "apply" | "held";

export interface BatchPlan {
  /** Decision per unique sequence number in the batch. */
  decisions: Map<number, SeqDecision>;
  /** The next `terminal_seq` the server will expect after this batch. */
  nextExpectedSeq: number;
  /** The first missing seq that forced a hold, or `null` when there is no gap. */
  gapAt: number | null;
}

/**
 * Classify a push batch's sequence numbers against the server's expected next
 * seq for the terminal (sync-protocol §5, C4). Commands below `expectedSeq` are
 * duplicates (already applied); from `expectedSeq` up, the contiguous run
 * applies; the first gap holds the remainder for the window. Command-level
 * idempotency (`command_id`) is enforced separately at the store — this decides
 * ordering only, so it is total and side-effect free.
 */
export function planBatch(expectedSeq: number, seqs: readonly number[]): BatchPlan {
  if (!Number.isInteger(expectedSeq) || expectedSeq < 0) {
    throw new RangeError(`expectedSeq must be a non-negative integer, got ${expectedSeq}`);
  }
  const uniqueSorted = [...new Set(seqs)].sort((a, b) => a - b);
  const decisions = new Map<number, SeqDecision>();
  let cur = expectedSeq;
  let gapAt: number | null = null;

  for (const s of uniqueSorted) {
    if (!Number.isInteger(s) || s < 0) {
      throw new RangeError(`terminal_seq must be a non-negative integer, got ${s}`);
    }
    if (s < expectedSeq) {
      decisions.set(s, "duplicate");
    } else if (gapAt !== null) {
      decisions.set(s, "held");
    } else if (s === cur) {
      decisions.set(s, "apply");
      cur += 1;
    } else {
      // s > cur: the run is broken; record the first missing seq and hold the rest.
      gapAt = cur;
      decisions.set(s, "held");
    }
  }

  return { decisions, nextExpectedSeq: cur, gapAt };
}

/**
 * The cursor (max `row_version`) a terminal should advance to after applying a
 * page of rows (sync-protocol §4). Never regresses below `current`.
 */
export function maxRowVersion(
  rows: ReadonlyArray<{ rowVersion: number | bigint }>,
  current: number | bigint = 0,
): number {
  let max = Number(current);
  for (const r of rows) {
    const v = Number(r.rowVersion);
    if (v > max) max = v;
  }
  return max;
}

/** When a gap's hold window expires, given when it was detected. */
export function gapWindowExpiresAt(
  detectedAtMs: number,
  windowMs: number = DEFAULT_GAP_WINDOW_MS,
): number {
  return detectedAtMs + windowMs;
}

/** True once a gap's hold window has passed (then held commands apply with an incident). */
export function isWindowExpired(windowExpiresAtMs: number, nowMs: number): boolean {
  return nowMs >= windowExpiresAtMs;
}

/**
 * Clock skew between when a command was recorded on the terminal and when the
 * server received it (sync-protocol C12). Absolute milliseconds.
 */
export function clockSkewMs(occurredAtMs: number, receivedAtMs: number): number {
  return Math.abs(receivedAtMs - occurredAtMs);
}

/** True when the skew exceeds the threshold and the command should be flagged (C12). */
export function isClockSkewed(
  skewMs: number,
  thresholdMs: number = CLOCK_SKEW_THRESHOLD_MS,
): boolean {
  return skewMs > thresholdMs;
}

/** The secondary dedup keys carried in a command payload (sync-protocol §5). */
export interface DedupKeys {
  saleId?: string;
  receiptNo?: string;
}

/**
 * Extract the secondary dedup keys from a command payload. These back the
 * `sale_id` and `(terminal_id, receipt_no)` unique constraints that catch a
 * duplicate arriving with a fresh `command_id` after a crash or restore (C2).
 * Only non-empty strings are returned.
 */
export function extractDedupKeys(payload: Record<string, unknown> | null | undefined): DedupKeys {
  const keys: DedupKeys = {};
  if (!payload) return keys;
  const saleId = payload.saleId;
  const receiptNo = payload.receiptNo;
  if (typeof saleId === "string" && saleId.length > 0) keys.saleId = saleId;
  if (typeof receiptNo === "string" && receiptNo.length > 0) keys.receiptNo = receiptNo;
  return keys;
}
