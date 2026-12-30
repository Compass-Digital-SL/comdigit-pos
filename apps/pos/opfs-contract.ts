/**
 * OPFS storage-seam contract harness (T21b). Runs the shared
 * `exerciseStorageDriverContract` against the real PWA OPFS driver (SQLite-WASM
 * + OPFS journal) in a cross-origin-isolated page, and writes PASS / the first
 * failure into #result for the Playwright test to read.
 */

import { exerciseStorageDriverContract } from "./src/storage/driver-contract.js";
import { createOpfsStorage } from "./src/storage/opfs-driver.js";

declare global {
  interface Window {
    __opfsContract?: { ok: boolean; message: string };
  }
}

async function run(): Promise<void> {
  const el = document.getElementById("result");
  const report = (ok: boolean, message: string) => {
    window.__opfsContract = { ok, message };
    if (el) el.textContent = `${ok ? "PASS" : "FAIL"}: ${message}`;
  };

  if (!crossOriginIsolated) {
    report(false, "page is not cross-origin isolated; OPFS sync access handles unavailable");
    return;
  }

  try {
    const { driver, seed } = await createOpfsStorage();
    await exerciseStorageDriverContract(driver, seed, (condition, message) => {
      if (!condition) throw new Error(message);
    });
    report(true, "OPFS driver satisfies the storage-seam contract");
  } catch (err) {
    report(false, err instanceof Error ? err.message : String(err));
  }
}

void run();
