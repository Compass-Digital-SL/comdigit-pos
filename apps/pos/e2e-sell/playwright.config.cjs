/**
 * Playwright config for the selling-screen E2E (T25): a whole shift, from opening to
 * card reconciliation, on the three layouts every screen must support. Drives the
 * Vite dev server and the `/sell-harness.html` page.
 *
 * Kept out of the pnpm workspace, like e2e-opfs: CI runs it with `pnpm dlx`.
 */
const { defineConfig, devices } = require("@playwright/test");

const chrome = devices["Desktop Chrome"];

module.exports = defineConfig({
  testDir: "./specs",
  timeout: 60000,
  use: { ...chrome, baseURL: "http://localhost:5174" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    { name: "tablet", use: { viewport: { width: 820, height: 1180 } } },
    { name: "phone", use: { viewport: { width: 360, height: 740 } } },
  ],
  webServer: {
    command: "pnpm --filter @comdigit/pos dev",
    url: "http://localhost:5174/sell-harness.html",
    reuseExistingServer: false,
    timeout: 120000,
  },
});
