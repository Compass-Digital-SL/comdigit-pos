/**
 * Playwright config for the OPFS storage-seam contract (T21b).
 *
 * OPFS `FileSystemSyncAccessHandle` and the SQLite-WASM `opfs-sahpool` VFS run
 * in headless Chromium, so this contract runs on an ordinary Linux CI runner
 * (not only Windows). It drives the Vite dev server (which sets the COOP/COEP
 * headers OPFS needs) and the `/opfs-contract.html` harness.
 *
 * Kept out of the pnpm workspace: the native CI job runs it with `pnpm dlx`.
 */
const { defineConfig, devices } = require("@playwright/test");

module.exports = defineConfig({
  testDir: "./specs",
  timeout: 60000,
  use: { ...devices["Desktop Chrome"], baseURL: "http://localhost:5174" },
  webServer: {
    command: "pnpm --filter @comdigit/pos dev",
    url: "http://localhost:5174/opfs-contract.html",
    reuseExistingServer: false,
    timeout: 120000,
  },
});
