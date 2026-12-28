/**
 * Local store driver seam (T21, ADR-0006).
 *
 * One schema and query layer runs over two platform stores:
 *   - **Tauri (desktop):** native SQLite (`journal_mode=WAL`, `synchronous=FULL`)
 *     plus an fsync'd JSONL journal, behind a Rust command layer (added in the
 *     T21b native follow-up).
 *   - **PWA:** SQLite-WASM on OPFS in a worker, with a second OPFS journal file.
 *
 * This interface is what the durability logic (startup self-check, safe mode,
 * pre-update backup) depends on, so that logic is written once and unit-tested
 * against an in-memory reference driver. It deliberately exposes only the
 * operations those flows need — not a general query API.
 */

/** One journaled sale (the fsync'd JSONL line, ADR-0006). */
export interface JournalEntry {
  readonly saleId: string;
  readonly receiptNo: number;
  readonly printed: boolean;
  readonly occurredAt: string;
  /** The full sale payload, replayed verbatim when re-importing. */
  readonly payload: unknown;
}

export interface StorageDriver {
  /** `PRAGMA quick_check`. Resolves false (or rejects) when the DB is corrupt. */
  quickCheck(): Promise<boolean>;

  /** Sale ids present in the journal. */
  journalSaleIds(): Promise<ReadonlySet<string>>;
  /** Sale ids present in the SQLite DB. */
  dbSaleIds(): Promise<ReadonlySet<string>>;
  /** Read one journal entry by sale id. */
  readJournalEntry(saleId: string): Promise<JournalEntry | undefined>;
  /** Re-import a sale found only in the journal back into the DB. */
  reimportSale(entry: JournalEntry): Promise<void>;

  /** All receipt numbers recorded in the DB (for the gap scan). */
  receiptNumbers(): Promise<readonly number[]>;
  /** Sale ids committed to the DB but not yet confirmed printed. */
  committedNotPrinted(): Promise<readonly string[]>;

  /** Pre-update backup: copy the live DB + journal aside before an app update. */
  backup(label: string): Promise<string>;

  /** Safe mode: move the corrupt store aside for support; returns its new name. */
  preserveCorruptStore(): Promise<string>;
  /** Safe mode: start a fresh empty DB + journal so selling can continue. */
  startFreshStore(): Promise<void>;
}
