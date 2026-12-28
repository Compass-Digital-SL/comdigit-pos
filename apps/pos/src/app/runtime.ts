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
import type { SyncClient, SyncStatus } from "../sync/index.js";

export interface PosRuntime {
  readonly keymap: KeymapRegistry;
  readonly sessionLock: SessionLock;
  readonly pinGuard: PinGuard;
  readonly pinStore: PinStore;
  readonly sync?: SyncClient;
  /** Subscribe to sync-status changes; returns an unsubscribe. */
  subscribeStatus(listener: (status: SyncStatus) => void): () => void;
  publishStatus(status: SyncStatus): void;
  lastStatus(): SyncStatus;
}

export interface CreateRuntimeOptions {
  readonly keymapOverrides?: RemapOverrides;
  readonly sync?: SyncClient;
  /** Device pepper for the local PIN store (platform key store / non-synced key). */
  readonly devicePepper?: string;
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

  return {
    keymap,
    sessionLock,
    pinGuard,
    pinStore,
    ...(opts.sync ? { sync: opts.sync } : {}),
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
  };
}
