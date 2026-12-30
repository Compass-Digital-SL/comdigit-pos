/**
 * PWA (OPFS) {@link StorageDriver} (T21b, ADR-0006, ADR-0013-A1).
 *
 * The web/PWA store: SQLite-WASM on the `opfs-sahpool` VFS plus a second OPFS
 * journal file, both owned by a worker (`opfs-worker.ts`). This module is a
 * main-thread RPC proxy: it forwards each seam call to the worker and resolves
 * with the reply, so the shared durability logic in `self-check.ts` runs
 * unchanged on the PWA.
 *
 * Requires cross-origin isolation (COOP/COEP) for OPFS sync access handles; the
 * dev server and the deployed PWA set those headers (see `vite.config.ts` and
 * `public/_headers`).
 */

import type { JournalEntry, StorageDriver } from "./driver.js";
import type { ContractSeed } from "./driver-contract.js";
import type { OpfsOp, OpfsRequest, OpfsResponse } from "./opfs-protocol.js";

/** True when OPFS with sync access handles is usable (PWA storage path). */
export function isOpfsAvailable(): boolean {
  return (
    typeof navigator !== "undefined" &&
    typeof navigator.storage?.getDirectory === "function" &&
    typeof Worker !== "undefined"
  );
}

interface Pending {
  resolve: (value: unknown) => void;
  reject: (reason: Error) => void;
}

class OpfsBridge {
  private nextId = 1;
  private readonly pending = new Map<number, Pending>();
  private deadError: Error | undefined;

  constructor(private readonly worker: Worker) {
    worker.addEventListener("message", (ev: MessageEvent<OpfsResponse>) => {
      const msg = ev.data;
      const p = this.pending.get(msg.id);
      if (!p) return;
      this.pending.delete(msg.id);
      if (msg.ok) p.resolve(msg.result);
      else p.reject(new Error(msg.error));
    });
    worker.addEventListener("error", (ev) => {
      // The worker is gone: fail the in-flight calls and every later one, so a
      // seam call after a crash rejects instead of hanging forever.
      this.deadError = new Error(`OPFS worker error: ${ev.message}`);
      for (const [, p] of this.pending) p.reject(this.deadError);
      this.pending.clear();
    });
  }

  call<T>(request: OpfsOp): Promise<T> {
    if (this.deadError) return Promise.reject(this.deadError);
    const id = this.nextId++;
    const message: OpfsRequest = { id, request };
    return new Promise<T>((resolve, reject) => {
      this.pending.set(id, { resolve: resolve as (v: unknown) => void, reject });
      this.worker.postMessage(message);
    });
  }
}

/**
 * Create the OPFS storage driver and its worker. The worker URL is resolved
 * with Vite's `new URL(..., import.meta.url)` + `{ type: "module" }` so the
 * worker and its SQLite-WASM chunk are emitted as separate assets.
 */
export async function createOpfsStorageDriver(worker?: Worker): Promise<StorageDriver> {
  return (await createOpfsStorage(worker)).driver;
}

/**
 * Like {@link createOpfsStorageDriver}, but also returns a {@link ContractSeed}
 * that writes through the worker's real journal/DB paths — used only by the
 * storage-seam contract test (Playwright, Chromium OPFS).
 */
export async function createOpfsStorage(
  worker?: Worker,
): Promise<{ driver: StorageDriver; seed: ContractSeed }> {
  const w = worker ?? new Worker(new URL("./opfs-worker.js", import.meta.url), { type: "module" });
  const bridge = new OpfsBridge(w);
  try {
    await bridge.call<void>({ op: "init" });
  } catch (err) {
    // Init failed (OPFS/SQLite-WASM unavailable): don't leak the worker; the
    // caller falls back to another driver.
    w.terminate();
    throw err;
  }

  const driver: StorageDriver = {
    quickCheck() {
      return bridge.call<boolean>({ op: "quickCheck" });
    },
    async journalSaleIds() {
      return new Set(await bridge.call<string[]>({ op: "journalSaleIds" }));
    },
    async dbSaleIds() {
      return new Set(await bridge.call<string[]>({ op: "dbSaleIds" }));
    },
    readJournalEntry(saleId) {
      return bridge
        .call<JournalEntry | null>({ op: "readJournalEntry", saleId })
        .then((e) => e ?? undefined);
    },
    reimportSale(entry) {
      return bridge.call<void>({ op: "reimportSale", entry });
    },
    receiptNumbers() {
      return bridge.call<number[]>({ op: "receiptNumbers" });
    },
    committedNotPrinted() {
      return bridge.call<string[]>({ op: "committedNotPrinted" });
    },
    backup(label) {
      return bridge.call<string>({ op: "backup", label });
    },
    preserveCorruptStore() {
      return bridge.call<string>({ op: "preserveCorruptStore" });
    },
    startFreshStore() {
      return bridge.call<void>({ op: "startFreshStore" });
    },
  };

  const seed: ContractSeed = {
    seedCommitted: (entry: JournalEntry) => bridge.call<void>({ op: "recordSale", entry }),
    seedJournalOnly: (entry: JournalEntry) => bridge.call<void>({ op: "seedJournalOnly", entry }),
  };

  return { driver, seed };
}
