import { describe, expect, it } from "vitest";
import { exerciseStorageDriverContract } from "./driver-contract.js";
import { MemoryStorageDriver } from "./memory-driver.js";

/**
 * The seam contract against the in-memory reference driver (Linux CI). The same
 * `exerciseStorageDriverContract` runs against the OPFS driver in the Playwright
 * browser suite and against the native Tauri driver in the WebDriver suite on
 * the Windows runner (T21b), so all three drivers prove one contract.
 */
describe("storage driver contract — memory driver", () => {
  it("satisfies the storage-seam contract", async () => {
    const driver = new MemoryStorageDriver();
    await exerciseStorageDriverContract(
      driver,
      {
        seedCommitted: (e) => driver.seedCommitted(e),
        seedJournalOnly: (e) => driver.seedJournalOnly(e),
      },
      (condition, message) => expect(condition, message).toBe(true),
    );
  });
});
