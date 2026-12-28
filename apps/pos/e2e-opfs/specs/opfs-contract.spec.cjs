const { test, expect } = require("@playwright/test");

/**
 * The PWA OPFS driver must satisfy the same storage-seam contract the memory
 * (Vitest) and native (cargo) drivers do (T21b). The harness page runs the
 * shared contract in a cross-origin-isolated context and reports the result.
 */
test("OPFS driver satisfies the storage-seam contract", async ({ page }) => {
  await page.goto("/opfs-contract.html");
  await expect(page.locator("#result")).toContainText(/PASS|FAIL/, { timeout: 45000 });
  const result = await page.evaluate(() => window.__opfsContract);
  expect(result, `OPFS contract: ${result?.message ?? "no result"}`).toBeTruthy();
  expect(result.ok, result.message).toBe(true);
});
