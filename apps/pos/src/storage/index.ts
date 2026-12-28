/** Public surface of the POS local store layer (T21, native drivers T21b). */
export type { JournalEntry, StorageDriver } from "./driver.js";
export { MemoryStorageDriver } from "./memory-driver.js";
export { createOpfsStorageDriver, isOpfsAvailable } from "./opfs-driver.js";
export {
  backupBeforeUpdate,
  findReceiptGaps,
  runStartupSelfCheck,
  type SelfCheckReport,
} from "./self-check.js";
export { createTauriStorageDriver, isTauri } from "./tauri-driver.js";

import type { StorageDriver } from "./driver.js";
import { MemoryStorageDriver } from "./memory-driver.js";
import { createOpfsStorageDriver, isOpfsAvailable } from "./opfs-driver.js";
import { createTauriStorageDriver, isTauri } from "./tauri-driver.js";

export type StoragePlatform = "tauri" | "opfs" | "memory";

export interface SelectedStorage {
  readonly platform: StoragePlatform;
  readonly driver: StorageDriver;
}

/**
 * Pick the real storage driver for the current runtime (T21b): native SQLite on
 * Tauri, SQLite-WASM/OPFS in the PWA, and the in-memory reference driver as a
 * last-resort fallback (e.g. a browser without OPFS — ADR-0006 keeps it only as
 * a fallback). The returned driver backs the startup self-check unchanged.
 */
export async function selectStorageDriver(): Promise<SelectedStorage> {
  if (isTauri()) {
    return { platform: "tauri", driver: createTauriStorageDriver() };
  }
  if (isOpfsAvailable()) {
    return { platform: "opfs", driver: await createOpfsStorageDriver() };
  }
  return { platform: "memory", driver: new MemoryStorageDriver() };
}
