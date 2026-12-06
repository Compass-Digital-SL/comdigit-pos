import { defineConfig, devices } from "@playwright/test";

/**
 * Playwright smoke for the admin shell at phone (360), tablet and desktop
 * (CLAUDE.md §3; T11 AC "every shell screen works at 360 px, tablet and
 * desktop"). The e2e run is self-contained: `next start` serves the built app
 * and a tiny mock API (`e2e/mock-api.mjs`) stands in for the backend, so no
 * database or live API is needed. Screenshots land in `e2e/screenshots`.
 *
 * Build the app first: `pnpm --filter @comdigit/admin build`.
 */
const PORT = Number(process.env.ADMIN_PORT ?? 3100);
const MOCK_PORT = Number(process.env.MOCK_API_PORT ?? 4100);
const baseURL = `http://localhost:${PORT}`;

export default defineConfig({
  testDir: "./e2e",
  testMatch: /.*\.spec\.ts/,
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 1 : 0,
  reporter: [["list"], ["html", { open: "never", outputFolder: "e2e/report" }]],
  use: { baseURL, trace: "on-first-retry" },
  projects: [
    { name: "desktop", use: { viewport: { width: 1280, height: 800 } } },
    { name: "tablet", use: { viewport: { width: 768, height: 1024 } } },
    { name: "phone", use: { ...devices["Pixel 5"], viewport: { width: 360, height: 780 } } },
  ],
  webServer: [
    {
      command: `node e2e/mock-api.mjs`,
      port: MOCK_PORT,
      reuseExistingServer: !process.env.CI,
      env: { MOCK_API_PORT: String(MOCK_PORT) },
    },
    {
      command: `pnpm exec next start -p ${PORT}`,
      port: PORT,
      reuseExistingServer: !process.env.CI,
      env: { API_INTERNAL_URL: `http://localhost:${MOCK_PORT}`, NODE_ENV: "production" },
    },
  ],
});
