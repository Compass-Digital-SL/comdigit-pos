/**
 * OPFS storage worker (T21b, ADR-0006, ADR-0013-A1).
 *
 * Owns the PWA's durable store off the main thread:
 *   - **SQLite-WASM** on the `opfs-sahpool` VFS (the ADR-0006 PWA store);
 *   - a **second OPFS journal** of fsync'd JSONL lines, one file per business
 *     day, written through `FileSystemSyncAccessHandle` (worker-only) and
 *     `flush()`ed before a write is considered complete.
 *
 * It answers the `opfs-protocol.ts` RPC. All durability *logic* (self-check,
 * safe mode) stays on the main thread in `self-check.ts`; this worker provides
 * only the same narrow operations the native Rust command layer does, so the
 * two platforms share one contract and one test suite.
 *
 * The project's tsconfig uses the DOM lib (not WebWorker) to avoid duplicate
 * global declarations, so the worker-only bits (`createSyncAccessHandle`, the
 * worker `self`) are typed with the small local interfaces below.
 */

import sqlite3InitModule from "@sqlite.org/sqlite-wasm";

import type { JournalEntry } from "./driver.js";
import type { OpfsOp, OpfsRequest, OpfsResponse } from "./opfs-protocol.js";

const DB_NAME = "/pos.sqlite";
const SAHPOOL = { name: "comdigit-pos", directory: "store/sahpool" } as const;
const JOURNAL_DIR = ["store", "journal"] as const;
const BACKUP_DIR = ["store", "backups"] as const;

/** OPFS sync access handle (worker-only; not in the DOM lib). */
interface SyncAccessHandle {
  write(buffer: ArrayBufferView, opts?: { at?: number }): number;
  getSize(): number;
  truncate(newSize: number): void;
  flush(): void;
  close(): void;
}
type SyncCapable = { createSyncAccessHandle(): Promise<SyncAccessHandle> };
type AsyncEntries = { entries(): AsyncIterable<[string, FileSystemHandle]> };

// sqlite-wasm's types vary by build; keep the surface we use loosely typed.
type Sqlite3 = Awaited<ReturnType<typeof sqlite3InitModule>>;
interface Db {
  exec(opts: { sql: string; bind?: unknown[] }): void;
  selectValue(sql: string): unknown;
  selectValues(sql: string): unknown[];
  close(): void;
  pointer: unknown;
}
type PoolUtil = { OpfsSAHPoolDb: new (path: string) => Db; unlink: (p: string) => void };

const workerCtx = self as unknown as {
  addEventListener(type: "message", cb: (ev: MessageEvent<OpfsRequest>) => void): void;
  postMessage(message: OpfsResponse): void;
};

function stamp(): string {
  return `${Date.now()}`;
}

async function writeFileDurable(handle: FileSystemFileHandle, bytes: Uint8Array): Promise<void> {
  const access = await (handle as unknown as SyncCapable).createSyncAccessHandle();
  try {
    // Truncate first so writing over an existing (possibly larger) file never
    // leaves stale trailing bytes in the copy.
    access.truncate(0);
    access.write(bytes, { at: 0 });
    access.flush();
  } finally {
    access.close();
  }
}

/** The fsync'd JSONL journal over OPFS sync access handles (worker-only). */
class OpfsJournal {
  private async dir(create = true): Promise<FileSystemDirectoryHandle> {
    let handle = await navigator.storage.getDirectory();
    for (const part of JOURNAL_DIR) handle = await handle.getDirectoryHandle(part, { create });
    return handle;
  }

  private dayFile(occurredAt: string): string {
    const day = occurredAt.slice(0, 10) || "0000-00-00";
    return `journal-${day}.jsonl`;
  }

  /** Append one JSONL line and flush it to disk before returning (fsync). */
  async append(entry: JournalEntry): Promise<void> {
    const dir = await this.dir();
    const file = await dir.getFileHandle(this.dayFile(entry.occurredAt), { create: true });
    const access = await (file as unknown as SyncCapable).createSyncAccessHandle();
    try {
      const bytes = new TextEncoder().encode(`${JSON.stringify(entry)}\n`);
      access.write(bytes, { at: access.getSize() });
      access.flush();
    } finally {
      access.close();
    }
  }

  private async readAll(): Promise<JournalEntry[]> {
    const out: JournalEntry[] = [];
    let dir: FileSystemDirectoryHandle;
    try {
      dir = await this.dir(false);
    } catch {
      return out;
    }
    for await (const [name, handle] of (dir as unknown as AsyncEntries).entries()) {
      if (!name.startsWith("journal-") || !name.endsWith(".jsonl")) continue;
      const file = await (handle as FileSystemFileHandle).getFile();
      for (const line of (await file.text()).split("\n")) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        try {
          out.push(JSON.parse(trimmed) as JournalEntry);
        } catch {
          // Torn trailing line (crash before flush completed): never completed.
        }
      }
    }
    return out;
  }

  async saleIds(): Promise<string[]> {
    return [...new Set((await this.readAll()).map((e) => e.saleId))];
  }

  async readEntry(saleId: string): Promise<JournalEntry | undefined> {
    let found: JournalEntry | undefined;
    for (const e of await this.readAll()) if (e.saleId === saleId) found = e;
    return found;
  }

  /** Copy every journal file into a backup directory. */
  async copyInto(dest: FileSystemDirectoryHandle): Promise<void> {
    let dir: FileSystemDirectoryHandle;
    try {
      dir = await this.dir(false);
    } catch {
      return;
    }
    const destJournal = await dest.getDirectoryHandle("journal", { create: true });
    for await (const [name, handle] of (dir as unknown as AsyncEntries).entries()) {
      const file = await (handle as FileSystemFileHandle).getFile();
      const target = await destJournal.getFileHandle(name, { create: true });
      await writeFileDurable(target, new Uint8Array(await file.arrayBuffer()));
    }
  }

  /** Move the current journal dir aside and start a fresh empty one. */
  async reset(): Promise<void> {
    const root = await navigator.storage.getDirectory();
    const store = await root.getDirectoryHandle("store", { create: true });
    try {
      const preserved = await store.getDirectoryHandle(`journal.corrupt-${stamp()}`, {
        create: true,
      });
      await this.copyInto(preserved);
      await store.removeEntry("journal", { recursive: true });
    } catch {
      // No existing journal to preserve.
    }
    await store.getDirectoryHandle("journal", { create: true });
  }
}

class OpfsStore {
  private db!: Db;
  private pool!: PoolUtil;
  private readonly journal = new OpfsJournal();

  constructor(private readonly sqlite3: Sqlite3) {}

  async open(): Promise<void> {
    const install = (
      this.sqlite3 as unknown as {
        installOpfsSAHPoolVfs(opts: typeof SAHPOOL): Promise<PoolUtil>;
      }
    ).installOpfsSAHPoolVfs;
    this.pool = await install(SAHPOOL);
    this.db = new this.pool.OpfsSAHPoolDb(DB_NAME);
    this.ensureSchema();
  }

  private ensureSchema(): void {
    this.db.exec({
      sql: `CREATE TABLE IF NOT EXISTS sales (
              sale_id     TEXT PRIMARY KEY,
              receipt_no  INTEGER NOT NULL,
              printed     INTEGER NOT NULL DEFAULT 0,
              occurred_at TEXT NOT NULL,
              payload     TEXT NOT NULL
            );
            CREATE UNIQUE INDEX IF NOT EXISTS sales_receipt_no ON sales (receipt_no);`,
    });
  }

  quickCheck(): boolean {
    try {
      return this.db.selectValue("PRAGMA quick_check") === "ok";
    } catch {
      return false;
    }
  }

  journalSaleIds(): Promise<string[]> {
    return this.journal.saleIds();
  }

  dbSaleIds(): string[] {
    return this.db.selectValues("SELECT sale_id FROM sales") as string[];
  }

  readJournalEntry(saleId: string): Promise<JournalEntry | undefined> {
    return this.journal.readEntry(saleId);
  }

  private insert(entry: JournalEntry): void {
    this.db.exec({
      sql: `INSERT OR IGNORE INTO sales (sale_id, receipt_no, printed, occurred_at, payload)
            VALUES (?, ?, ?, ?, ?)`,
      bind: [
        entry.saleId,
        entry.receiptNo,
        entry.printed ? 1 : 0,
        entry.occurredAt,
        JSON.stringify(entry.payload),
      ],
    });
  }

  reimportSale(entry: JournalEntry): void {
    this.insert(entry);
  }

  /** Durable write path: journal fsync first, then the DB commit (ADR-0006). */
  async recordSale(entry: JournalEntry): Promise<void> {
    await this.journal.append(entry);
    this.insert(entry);
  }

  /** Test-support: append to the journal only (crash-after-journal case). */
  async seedJournalOnly(entry: JournalEntry): Promise<void> {
    await this.journal.append(entry);
  }

  receiptNumbers(): number[] {
    return this.db.selectValues("SELECT receipt_no FROM sales ORDER BY receipt_no") as number[];
  }

  committedNotPrinted(): string[] {
    return this.db.selectValues(
      "SELECT sale_id FROM sales WHERE printed = 0 ORDER BY receipt_no",
    ) as string[];
  }

  private exportBytes(): Uint8Array {
    const api = (
      this.sqlite3 as unknown as {
        capi: { sqlite3_js_db_export(p: unknown): Uint8Array };
      }
    ).capi;
    return api.sqlite3_js_db_export(this.db.pointer);
  }

  private async backupsDir(): Promise<FileSystemDirectoryHandle> {
    let handle = await navigator.storage.getDirectory();
    for (const part of BACKUP_DIR) handle = await handle.getDirectoryHandle(part, { create: true });
    return handle;
  }

  /** Pre-update backup: export the DB bytes + copy the journal into a folder. */
  async backup(label: string): Promise<string> {
    const name = `${label}-${stamp()}`;
    const dest = await (await this.backupsDir()).getDirectoryHandle(name, { create: true });
    const dbFile = await dest.getFileHandle("pos.sqlite", { create: true });
    await writeFileDurable(dbFile, this.exportBytes());
    await this.journal.copyInto(dest);
    return `store/backups/${name}`;
  }

  /** Safe mode: export the corrupt DB aside for support, then drop it. */
  async preserveCorruptStore(): Promise<string> {
    const name = `pos.corrupt-${stamp()}.sqlite`;
    try {
      const root = await navigator.storage.getDirectory();
      const store = await root.getDirectoryHandle("store", { create: true });
      const file = await store.getFileHandle(name, { create: true });
      await writeFileDurable(file, this.exportBytes());
    } catch {
      // Too corrupt to export; the sahpool file is still unlinked below.
    }
    this.db.close();
    this.pool.unlink(DB_NAME);
    return `store/${name}`;
  }

  /** Safe mode: fresh journal + fresh empty DB so selling continues. */
  async startFreshStore(): Promise<void> {
    await this.journal.reset();
    this.db = new this.pool.OpfsSAHPoolDb(DB_NAME);
    this.ensureSchema();
  }
}

let store: OpfsStore | undefined;

async function handle(op: OpfsOp): Promise<unknown> {
  if (op.op === "init") {
    if (!store) {
      store = new OpfsStore(await sqlite3InitModule());
      await store.open();
    }
    return undefined;
  }
  if (!store) throw new Error("OPFS store not initialised");
  switch (op.op) {
    case "quickCheck":
      return store.quickCheck();
    case "journalSaleIds":
      return store.journalSaleIds();
    case "dbSaleIds":
      return store.dbSaleIds();
    case "readJournalEntry":
      return (await store.readJournalEntry(op.saleId)) ?? null;
    case "reimportSale":
      return store.reimportSale(op.entry);
    case "recordSale":
      return store.recordSale(op.entry);
    case "seedJournalOnly":
      return store.seedJournalOnly(op.entry);
    case "receiptNumbers":
      return store.receiptNumbers();
    case "committedNotPrinted":
      return store.committedNotPrinted();
    case "backup":
      return store.backup(op.label);
    case "preserveCorruptStore":
      return store.preserveCorruptStore();
    case "startFreshStore":
      return store.startFreshStore();
  }
}

workerCtx.addEventListener("message", (ev: MessageEvent<OpfsRequest>) => {
  const { id, request } = ev.data;
  handle(request).then(
    (result) => workerCtx.postMessage({ id, ok: true, result }),
    (error: unknown) =>
      workerCtx.postMessage({
        id,
        ok: false,
        error: error instanceof Error ? error.message : String(error),
      }),
  );
});
