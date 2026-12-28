/**
 * In-memory reference {@link StorageDriver} (T21).
 *
 * Used by the self-check / safe-mode unit tests and as a fallback store in the
 * app shell before the native (Tauri SQLite) and PWA (SQLite-WASM/OPFS) drivers
 * are wired. It models the few behaviours durability logic depends on — a
 * corrupt flag, a journal and DB sale set, receipt numbers, and a fresh-store
 * reset — not a real query engine.
 */

import type { JournalEntry, StorageDriver } from "./driver.js";

export class MemoryStorageDriver implements StorageDriver {
  corrupt = false;
  private journal = new Map<string, JournalEntry>();
  private db = new Map<string, JournalEntry>();
  private backups: string[] = [];
  private preserved: string[] = [];

  /** Seed a sale into both the journal and the DB (the committed case). */
  seedCommitted(entry: JournalEntry): void {
    this.journal.set(entry.saleId, entry);
    this.db.set(entry.saleId, entry);
  }

  /** Seed a sale into the journal only (crash after journal, before DB commit). */
  seedJournalOnly(entry: JournalEntry): void {
    this.journal.set(entry.saleId, entry);
  }

  async quickCheck(): Promise<boolean> {
    return !this.corrupt;
  }

  async journalSaleIds(): Promise<ReadonlySet<string>> {
    return new Set(this.journal.keys());
  }

  async dbSaleIds(): Promise<ReadonlySet<string>> {
    return new Set(this.db.keys());
  }

  async readJournalEntry(saleId: string): Promise<JournalEntry | undefined> {
    return this.journal.get(saleId);
  }

  async reimportSale(entry: JournalEntry): Promise<void> {
    this.db.set(entry.saleId, entry);
  }

  async receiptNumbers(): Promise<readonly number[]> {
    return [...this.db.values()].map((e) => e.receiptNo);
  }

  async committedNotPrinted(): Promise<readonly string[]> {
    return [...this.db.values()].filter((e) => !e.printed).map((e) => e.saleId);
  }

  async backup(label: string): Promise<string> {
    const name = `backup-${label}-${this.backups.length}`;
    this.backups.push(name);
    return name;
  }

  async preserveCorruptStore(): Promise<string> {
    const name = `corrupt-${this.preserved.length}.sqlite`;
    this.preserved.push(name);
    return name;
  }

  async startFreshStore(): Promise<void> {
    this.corrupt = false;
    this.journal = new Map();
    this.db = new Map();
  }
}
