/**
 * Startup self-check and safe mode (T21, sync-protocol §7, ADR-0006).
 *
 * Runs the five startup steps the protocol mandates and returns a report the
 * shell shows the cashier and sends to `/health`:
 *   1. `PRAGMA quick_check`.
 *   2. Journal ↔ DB cross-check; re-import sales found only in the journal.
 *   3. Receipt-sequence gap scan.
 *   4. "Committed but not printed" reprint prompt.
 *   5. (Caller) report to `/health`.
 *
 * **Safe mode:** if the DB is corrupt (quick_check fails or throws), the old
 * store is preserved for support and a fresh DB + journal is started so selling
 * continues — the shell does not block on a broken file.
 *
 * Pure orchestration over the {@link StorageDriver} seam, so it is identical on
 * Tauri and the PWA and fully unit-testable.
 */

import type { StorageDriver } from "./driver.js";

export interface SelfCheckReport {
  /** True when the DB was healthy (false means safe mode started). */
  readonly ok: boolean;
  readonly quickCheckPassed: boolean;
  /** Sales that were in the journal but missing from the DB, now re-imported. */
  readonly reimportedSaleIds: readonly string[];
  /** Missing receipt numbers inside the recorded range. */
  readonly receiptGaps: readonly number[];
  /** Committed sales awaiting a reprint decision. */
  readonly reprintPromptSaleIds: readonly string[];
  readonly safeMode: boolean;
  /** Where the corrupt store was preserved (safe mode only). */
  readonly preservedStore?: string;
  readonly ranAt: string;
}

/** Missing integers inside [min(numbers), max(numbers)]. */
export function findReceiptGaps(numbers: readonly number[]): number[] {
  if (numbers.length < 2) return [];
  const present = new Set(numbers);
  const min = Math.min(...numbers);
  const max = Math.max(...numbers);
  const gaps: number[] = [];
  for (let n = min; n <= max; n++) if (!present.has(n)) gaps.push(n);
  return gaps;
}

export async function runStartupSelfCheck(
  driver: StorageDriver,
  now: () => number = Date.now,
): Promise<SelfCheckReport> {
  const ranAt = new Date(now()).toISOString();

  // Step 1: quick_check. A thrown error (cannot open) is treated as corrupt.
  let healthy: boolean;
  try {
    healthy = await driver.quickCheck();
  } catch {
    healthy = false;
  }

  if (!healthy) {
    const preservedStore = await driver.preserveCorruptStore();
    await driver.startFreshStore();
    return {
      ok: false,
      quickCheckPassed: false,
      reimportedSaleIds: [],
      receiptGaps: [],
      reprintPromptSaleIds: [],
      safeMode: true,
      preservedStore,
      ranAt,
    };
  }

  // Step 2: journal ↔ DB cross-check. Re-import sales only in the journal.
  const [journalIds, dbIds] = await Promise.all([driver.journalSaleIds(), driver.dbSaleIds()]);
  const reimportedSaleIds: string[] = [];
  for (const saleId of journalIds) {
    if (dbIds.has(saleId)) continue;
    const entry = await driver.readJournalEntry(saleId);
    if (entry) {
      await driver.reimportSale(entry);
      reimportedSaleIds.push(saleId);
    }
  }

  // Step 3: receipt gap scan.
  const receiptGaps = findReceiptGaps(await driver.receiptNumbers());

  // Step 4: committed-but-not-printed reprint prompt.
  const reprintPromptSaleIds = [...(await driver.committedNotPrinted())];

  return {
    ok: true,
    quickCheckPassed: true,
    reimportedSaleIds,
    receiptGaps,
    reprintPromptSaleIds,
    safeMode: false,
    ranAt,
  };
}

/**
 * Pre-update local backup (ADR-0006): snapshot the DB + journal before applying
 * an app update, so a bad update can be rolled back with data intact.
 */
export async function backupBeforeUpdate(driver: StorageDriver, version: string): Promise<string> {
  return driver.backup(`pre-update-${version}`);
}
