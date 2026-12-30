/**
 * Storage-seam contract (T21b).
 *
 * One framework-agnostic exercise that every {@link StorageDriver} must satisfy
 * — the in-memory reference driver, the native Tauri driver, and the PWA OPFS
 * driver. It asserts the behaviours the startup self-check and safe mode depend
 * on, so the native and OPFS drivers prove the same contract the memory driver
 * does, on their own platforms:
 *   - a fresh store passes `quick_check` and is empty;
 *   - a journal-only sale is visible and re-importable (the crash-after-journal
 *     case the self-check recovers);
 *   - the full startup self-check reports a clean recovery;
 *   - a pre-update backup returns a non-empty location.
 *
 * It takes an `assert(cond, message)` callback so the same code runs under
 * Vitest (memory driver, Linux CI), Playwright (OPFS driver, browser CI) and
 * the Tauri WebDriver suite (native driver, Windows CI).
 */

import type { JournalEntry, StorageDriver } from "./driver.js";
import { runStartupSelfCheck } from "./self-check.js";

export type ContractAssert = (condition: boolean, message: string) => void;

/**
 * A driver that can seed sales for the contract. The memory driver has
 * `seedCommitted`/`seedJournalOnly`; the native/OPFS drivers seed through their
 * real write path (`recordSale`) and a journal-only append, injected here.
 */
export interface ContractSeed {
  /** Seed a sale into both DB and journal (a completed, committed sale). */
  seedCommitted(entry: JournalEntry): Promise<void> | void;
  /** Seed a sale into the journal only (crash after journal, before DB commit). */
  seedJournalOnly(entry: JournalEntry): Promise<void> | void;
}

function sale(saleId: string, receiptNo: number, printed = true): JournalEntry {
  return {
    saleId,
    receiptNo,
    printed,
    occurredAt: "2026-12-28T10:00:00.000Z",
    payload: { saleId, receiptNo },
  };
}

/** Run the full seam contract against `driver`, seeding through `seed`. */
export async function exerciseStorageDriverContract(
  driver: StorageDriver,
  seed: ContractSeed,
  assert: ContractAssert,
): Promise<void> {
  // A fresh store is intact and empty.
  assert(await driver.quickCheck(), "fresh store must pass quick_check");
  assert((await driver.dbSaleIds()).size === 0, "fresh store must have no sales");

  // A committed sale is in both the DB and the journal.
  await seed.seedCommitted(sale("s1", 1));
  assert((await driver.dbSaleIds()).has("s1"), "committed sale must be in the DB");
  assert((await driver.journalSaleIds()).has("s1"), "committed sale must be in the journal");

  // A journal-only sale (crash after journal) is visible and re-importable.
  await seed.seedJournalOnly(sale("ghost", 2, false));
  assert((await driver.journalSaleIds()).has("ghost"), "journal-only sale must be in the journal");
  assert(!(await driver.dbSaleIds()).has("ghost"), "journal-only sale must not yet be in the DB");
  const entry = await driver.readJournalEntry("ghost");
  assert(entry?.saleId === "ghost", "readJournalEntry must return the journal-only sale");
  if (entry) await driver.reimportSale(entry);
  assert((await driver.dbSaleIds()).has("ghost"), "reimportSale must land the sale in the DB");

  // The full startup self-check reports a clean, non-safe-mode recovery.
  const report = await runStartupSelfCheck(driver);
  assert(report.ok && report.quickCheckPassed, "self-check must pass on an intact store");
  assert(report.safeMode === false, "an intact store must not enter safe mode");

  // committed-but-not-printed surfaces the unprinted sale for the reprint prompt.
  assert(
    (await driver.committedNotPrinted()).includes("ghost"),
    "unprinted sale must appear in committedNotPrinted",
  );

  // A pre-update backup returns a non-empty location.
  const location = await driver.backup("contract-test");
  assert(location.length > 0, "backup must return a non-empty location");
}
