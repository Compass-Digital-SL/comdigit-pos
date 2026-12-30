/**
 * POS shell runtime (T21).
 *
 * Builds and holds the shell singletons — keymap registry, session lock, PIN
 * guard — and the reactive sync status. Platform wiring (which storage driver,
 * which transport) is injected so the same shell runs under Tauri and the PWA.
 * The heavy sync loop/driver wiring is intentionally minimal here; this is the
 * composition root the screens read from.
 */

import { PinGuard, PinStore, SessionLock } from "../auth/index.js";
import { DEFAULT_KEYMAP, KeymapRegistry, type RemapOverrides } from "../keymap/index.js";
import {
  runStartupSelfCheck,
  type SelfCheckReport,
  type StorageDriver,
  type StoragePlatform,
  selectStorageDriver,
} from "../storage/index.js";
import type { SyncClient, SyncStatus } from "../sync/index.js";

export interface PosRuntime {
  readonly keymap: KeymapRegistry;
  readonly sessionLock: SessionLock;
  readonly pinGuard: PinGuard;
  readonly pinStore: PinStore;
  readonly sync?: SyncClient;
  /** The selected local store driver (Tauri/OPFS/memory), once bootstrapped. */
  readonly storage?: StorageDriver;
  readonly storagePlatform?: StoragePlatform;
  /** Subscribe to sync-status changes; returns an unsubscribe. */
  subscribeStatus(listener: (status: SyncStatus) => void): () => void;
  publishStatus(status: SyncStatus): void;
  lastStatus(): SyncStatus;
  /** The last startup self-check report, if the self-check has run. */
  lastSelfCheck(): SelfCheckReport | undefined;
}

export interface CreateRuntimeOptions {
  readonly keymapOverrides?: RemapOverrides;
  readonly sync?: SyncClient;
  /** Device pepper for the local PIN store (platform key store / non-synced key). */
  readonly devicePepper?: string;
  /** Local store driver + its platform (from {@link selectStorageDriver}). */
  readonly storage?: StorageDriver;
  readonly storagePlatform?: StoragePlatform;
}

const OFFLINE_UNKNOWN: SyncStatus = {
  phase: "unenrolled",
  online: false,
  unsyncedCount: 0,
  unsyncedAgeMs: undefined,
  lastError: undefined,
};

export function createPosRuntime(opts: CreateRuntimeOptions = {}): PosRuntime {
  const keymap = new KeymapRegistry(DEFAULT_KEYMAP, opts.keymapOverrides ?? {});
  const sessionLock = new SessionLock();
  const pinGuard = new PinGuard();
  const pinStore = new PinStore(opts.devicePepper ?? "dev-unprovisioned-pepper");
  const listeners = new Set<(s: SyncStatus) => void>();
  let status: SyncStatus = opts.sync?.status() ?? OFFLINE_UNKNOWN;
  let selfCheck: SelfCheckReport | undefined;

  return {
    keymap,
    sessionLock,
    pinGuard,
    pinStore,
    ...(opts.sync ? { sync: opts.sync } : {}),
    ...(opts.storage ? { storage: opts.storage } : {}),
    ...(opts.storagePlatform ? { storagePlatform: opts.storagePlatform } : {}),
    subscribeStatus(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    publishStatus(next) {
      status = next;
      for (const l of listeners) l(next);
    },
    lastStatus() {
      return status;
    },
    lastSelfCheck() {
      return selfCheck;
    },
    // Internal: set by bootstrapPosRuntime once the self-check completes.
    _setSelfCheck(report: SelfCheckReport) {
      selfCheck = report;
    },
  } as PosRuntime & { _setSelfCheck(report: SelfCheckReport): void };
}

/**
 * Boot the shell runtime for the current platform (T21b): select the real
 * storage driver, run the startup self-check (which recovers into safe mode on
 * a corrupt DB rather than blocking), and report it to `/health` when a sync
 * client is present. Selling must never fail to start, so a selection or
 * self-check error falls back to a runtime with no storage and is surfaced, not
 * thrown.
 */
export async function bootstrapPosRuntime(
  opts: CreateRuntimeOptions = {},
): Promise<{ runtime: PosRuntime; report: SelfCheckReport | undefined }> {
  let selected: Awaited<ReturnType<typeof selectStorageDriver>> | undefined;
  try {
    selected = await selectStorageDriver();
  } catch {
    const runtime = createPosRuntime(opts);
    return { runtime, report: undefined };
  }

  const runtime = createPosRuntime({
    ...opts,
    storage: selected.driver,
    storagePlatform: selected.platform,
  }) as PosRuntime & { _setSelfCheck(report: SelfCheckReport): void };

  let report: SelfCheckReport | undefined;
  try {
    report = await runStartupSelfCheck(selected.driver);
    runtime._setSelfCheck(report);
    if (opts.sync && report) {
      await opts.sync.sendHealth(report.ranAt).catch(() => undefined);
    }
  } catch {
    // A self-check failure must not stop the shell from starting.
  }
  return { runtime, report };
}
