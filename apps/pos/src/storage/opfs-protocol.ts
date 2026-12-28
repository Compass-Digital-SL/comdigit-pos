/**
 * OPFS worker RPC protocol (T21b, ADR-0006).
 *
 * The PWA storage driver runs SQLite-WASM and the journal inside a dedicated
 * worker, because OPFS `FileSystemSyncAccessHandle` (the durable, fsync-like
 * write path the journal needs) and the `opfs-sahpool` SQLite VFS are only
 * available off the main thread. The main-thread driver (`opfs-driver.ts`) is a
 * thin request/response proxy over these messages; the worker
 * (`opfs-worker.ts`) does the real work.
 */

import type { JournalEntry } from "./driver.js";

/** The durability operations the worker exposes, mirroring StorageDriver. */
export type OpfsOp =
  | { op: "init" }
  | { op: "quickCheck" }
  | { op: "journalSaleIds" }
  | { op: "dbSaleIds" }
  | { op: "readJournalEntry"; saleId: string }
  | { op: "reimportSale"; entry: JournalEntry }
  | { op: "recordSale"; entry: JournalEntry }
  // Test-support only (storage-seam contract): append to the journal without a
  // DB commit, to reproduce the crash-after-journal case.
  | { op: "seedJournalOnly"; entry: JournalEntry }
  | { op: "receiptNumbers" }
  | { op: "committedNotPrinted" }
  | { op: "backup"; label: string }
  | { op: "preserveCorruptStore" }
  | { op: "startFreshStore" };

export interface OpfsRequest {
  readonly id: number;
  readonly request: OpfsOp;
}

export type OpfsResponse =
  | { readonly id: number; readonly ok: true; readonly result: unknown }
  | { readonly id: number; readonly ok: false; readonly error: string };
