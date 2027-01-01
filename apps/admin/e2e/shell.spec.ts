import { expect, test } from "@playwright/test";

/**
 * Smoke + screenshots for the admin shell. Each test runs under all three
 * viewport projects (phone/tablet/desktop), so the screenshots cover the
 * responsive layouts the acceptance criteria call for.
 */

test("sign-in screen renders and is reachable", async ({ page }, testInfo) => {
  await page.goto("/signin");
  await expect(page.getByRole("heading", { name: "Sign in" })).toBeVisible();
  await expect(page.getByLabel("Email")).toBeVisible();
  await page.screenshot({
    path: `e2e/screenshots/signin-${testInfo.project.name}.png`,
    fullPage: true,
  });
});

test("dashboard shell shows capability-driven nav", async ({ page }, testInfo) => {
  await page.goto("/dashboard");
  await expect(page.getByRole("heading", { name: "Dashboard" })).toBeVisible();

  // Enabled modules appear; non-enabled modules do not (mock enables
  // catalog/inventory/pos-core/settings only; the member holds settings.read).
  const nav = page.getByRole("navigation");
  await expect(nav.getByRole("link", { name: "Dashboard" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Catalog" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Inventory" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Settings" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Sales" })).toBeVisible();
  await expect(nav.getByRole("link", { name: "Customers" })).toHaveCount(0);
  await expect(nav.getByRole("link", { name: "Reports" })).toHaveCount(0);

  await page.screenshot({
    path: `e2e/screenshots/dashboard-${testInfo.project.name}.png`,
    fullPage: true,
  });
});

test("Ctrl+K command palette finds a navigable page", async ({ page }) => {
  await page.goto("/dashboard");
  await page.keyboard.press("Control+k");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await dialog.getByRole("combobox").fill("Settings");
  await expect(dialog.getByText("Settings")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/settings$/);
});

test("every page is served with a strict, nonce-based CSP", async ({ page }) => {
  const response = await page.goto("/signin");
  const csp = response?.headers()["content-security-policy"] ?? "";
  expect(csp).toMatch(/script-src[^;]*'nonce-/);
  expect(csp).toMatch(/script-src[^;]*'strict-dynamic'/);
  const scriptSrc = csp
    .split(";")
    .map((p) => p.trim())
    .find((p) => p.startsWith("script-src"));
  expect(scriptSrc).not.toContain("'unsafe-inline'");
  expect(csp).toContain("object-src 'none'");
  expect(csp).toContain("frame-ancestors 'none'");
});

test("the location switcher lists the tenant's locations", async ({ page }) => {
  await page.goto("/dashboard");
  const switcher = page.getByRole("combobox", { name: "Location" });
  await expect(switcher).toBeVisible();
  await expect(switcher.getByRole("option")).toHaveCount(2);
});
