/**
 * Batch selection for a batch-tracked line (T22; PH-4, sync-protocol C6).
 *
 * FEFO (first-expiry-first-out) is the default and is decided by the shared core
 * ({@link allocateFefo}); the cashier may override with a manual pick, but an
 * **expired batch is blocked offline** under pharmacy rules (and whenever the
 * tenant enables `batches-expiry.blockExpiredSale`), with no network needed —
 * the terminal knows the expiry dates from its last sync. This module turns a
 * quantity (in the line's base-unit milli) into concrete {@link BatchDraw}s, or
 * reports why a manual pick is refused.
 */

import { allocateFefo, type BatchStock, isBatchExpired } from "@comdigit/core";
import type { BatchDraw } from "./types.js";

/** A batch available at the terminal, with its MRP override and a display label. */
export interface AvailableBatch extends BatchStock {
  /** The batch's own MRP override, minor units per base unit; null = use product MRP. */
  readonly mrpOverrideMinor: number | null;
  /** Human label for the picker (batch/lot code). */
  readonly label?: string;
}

export interface BatchPlanOptions {
  /** Today, ISO calendar day in the tenant tz. */
  readonly asOf: string;
  /** Block expired batches (pharmacy always true; retail per tenant setting). */
  readonly blockExpired: boolean;
}

/** The outcome of an automatic FEFO plan. */
export interface FefoPlan {
  readonly draws: readonly BatchDraw[];
  /** Unmet quantity in milli (> 0 when stock is short — an oversell to flag, C1). */
  readonly shortfallMilli: bigint;
}

/** Is a batch expired (and thus blocked) as of the given day? */
export function isBatchBlocked(batch: AvailableBatch, opts: BatchPlanOptions): boolean {
  return opts.blockExpired && isBatchExpired(batch.expiry, opts.asOf);
}

/** Automatic FEFO plan for `requiredMilli` across the available batches. */
export function planFefo(
  batches: readonly AvailableBatch[],
  requiredMilli: bigint,
  opts: BatchPlanOptions,
): FefoPlan {
  const result = allocateFefo(batches, requiredMilli, {
    asOf: opts.asOf,
    blockExpired: opts.blockExpired,
  });
  const byId = new Map(batches.map((b) => [b.batchId, b]));
  const draws: BatchDraw[] = result.lines.map((l) => {
    const batch = byId.get(l.batchId);
    return {
      batchId: l.batchId,
      qtyMilli: l.qtyMilli,
      expiry: batch?.expiry ?? null,
      mrpOverrideMinor: batch?.mrpOverrideMinor ?? null,
    };
  });
  return { draws, shortfallMilli: result.shortfallMilli };
}

/** One line of a manual pick: how much to draw from a named batch. */
export interface ManualPick {
  readonly batchId: string;
  readonly qtyMilli: bigint;
}

export type ManualPlan =
  | { readonly ok: true; readonly draws: readonly BatchDraw[] }
  | {
      readonly ok: false;
      readonly reason: "unknown-batch" | "expired" | "insufficient";
      readonly batchId: string;
    };

/**
 * Validate a manual batch pick. Rejects an unknown batch, an expired batch when
 * blocking is on (PH-4), and a draw larger than the batch's on-hand. On success
 * returns the draws (negative/zero picks are ignored).
 */
export function planManual(
  picks: readonly ManualPick[],
  batches: readonly AvailableBatch[],
  opts: BatchPlanOptions,
): ManualPlan {
  const byId = new Map(batches.map((b) => [b.batchId, b]));
  const draws: BatchDraw[] = [];
  for (const pick of picks) {
    if (pick.qtyMilli <= 0n) continue;
    const batch = byId.get(pick.batchId);
    if (!batch) return { ok: false, reason: "unknown-batch", batchId: pick.batchId };
    if (isBatchBlocked(batch, opts)) return { ok: false, reason: "expired", batchId: pick.batchId };
    if (pick.qtyMilli > batch.availableMilli) {
      return { ok: false, reason: "insufficient", batchId: pick.batchId };
    }
    draws.push({
      batchId: batch.batchId,
      qtyMilli: pick.qtyMilli,
      expiry: batch.expiry,
      mrpOverrideMinor: batch.mrpOverrideMinor,
    });
  }
  return { ok: true, draws };
}

/** Total quantity across a set of draws, in milli. */
export function drawTotalMilli(draws: readonly BatchDraw[]): bigint {
  return draws.reduce((acc, d) => acc + d.qtyMilli, 0n);
}
