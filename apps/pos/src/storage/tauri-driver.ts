/**
 * Native (Tauri) {@link StorageDriver} (T21b, ADR-0006).
 *
 * Thin bridge from the storage seam to the Rust command layer
 * (`apps/pos/src-tauri/src/commands.rs`), which owns the durable SQLite store
 * (WAL + `synchronous=FULL`) and the fsync'd JSONL journal. All the durability
 * *logic* (self-check, safe-mode orchestration, pre-update backup) stays in
 * `self-check.ts` over this seam, so it is identical on Tauri and the PWA and
 * unit-tested against the in-memory reference driver.
 *
 * `invoke` is imported lazily so the module is importable (and tree-shakeable)
 * in the PWA/test bundles where `@tauri-apps/api` is not loaded.
 */

import type { JournalEntry, StorageDriver } from "./driver.js";

type Invoke = <T>(cmd: string, args?: Record<string, unknown>) => Promise<T>;

/** True inside the Tauri WebView (the native desktop runtime). */
export function isTauri(): boolean {
  return typeof globalThis !== "undefined" && "__TAURI_INTERNALS__" in globalThis;
}

async function tauriInvoke(): Promise<Invoke> {
  const mod = (await import("@tauri-apps/api/core")) as { invoke: Invoke };
  return mod.invoke;
}

/**
 * Build the native storage driver. Pass a custom `invoke` only in tests; in the
 * app it is resolved from `@tauri-apps/api/core`.
 */
export function createTauriStorageDriver(invoke?: Invoke): StorageDriver {
  const call: Invoke = invoke ? invoke : (cmd, args) => tauriInvoke().then((fn) => fn(cmd, args));

  return {
    quickCheck() {
      return call<boolean>("quick_check");
    },
    async journalSaleIds() {
      return new Set(await call<string[]>("journal_sale_ids"));
    },
    async dbSaleIds() {
      return new Set(await call<string[]>("db_sale_ids"));
    },
    readJournalEntry(saleId) {
      return call<JournalEntry | null>("read_journal_entry", { saleId }).then(
        (e) => e ?? undefined,
      );
    },
    reimportSale(entry) {
      return call<void>("reimport_sale", { entry });
    },
    receiptNumbers() {
      return call<number[]>("receipt_numbers");
    },
    committedNotPrinted() {
      return call<string[]>("committed_not_printed");
    },
    backup(label) {
      return call<string>("backup", { label });
    },
    preserveCorruptStore() {
      return call<string>("preserve_corrupt_store");
    },
    startFreshStore() {
      return call<void>("start_fresh_store");
    },
  };
}
