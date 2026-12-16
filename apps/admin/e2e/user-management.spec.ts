import { expect, test } from "@playwright/test";

/**
 * T12 user-management UI. Each test runs under all three viewport projects
 * (phone 360 / tablet / desktop), so the screenshots cover the responsive
 * layouts the acceptance criteria call for. The mock API (e2e/mock-api.mjs)
 * stands in for the backend.
 */

test("users page lists staff and offers invite", async ({ page }, testInfo) => {
  await page.goto("/settings/users");
  await expect(page.getByRole("heading", { name: "Users", level: 1 })).toBeVisible();
  await expect(page.getByText("owner@example.com")).toBeVisible();
  await expect(page.getByText("carl@example.com")).toBeVisible();
  await expect(page.getByRole("heading", { name: "Pending invitations" })).toBeVisible();
  await expect(page.getByText("new.hire@example.com")).toBeVisible();
  await page.screenshot({
    path: `e2e/screenshots/users-${testInfo.project.name}.png`,
    fullPage: true,
  });
});

test("roles page shows system + custom roles and the create action", async ({ page }, testInfo) => {
  await page.goto("/settings/roles");
  await expect(page.getByRole("heading", { name: "Roles", level: 1 })).toBeVisible();
  await expect(page.getByText("Owner")).toBeVisible();
  await expect(page.getByText("Floor Lead")).toBeVisible();
  await expect(page.getByRole("button", { name: "New role" })).toBeVisible();
  await page.screenshot({
    path: `e2e/screenshots/roles-${testInfo.project.name}.png`,
    fullPage: true,
  });
});

test("audit page renders entries with both identities", async ({ page }, testInfo) => {
  await page.goto("/settings/audit");
  await expect(page.getByRole("heading", { name: "Audit log", level: 1 })).toBeVisible();
  await expect(page.getByText("users.invited")).toBeVisible();
  await expect(page.getByRole("columnheader", { name: "Impersonator" })).toBeVisible();
  await page.screenshot({
    path: `e2e/screenshots/audit-${testInfo.project.name}.png`,
    fullPage: true,
  });
});

test("support access offers a consent grant form", async ({ page }, testInfo) => {
  await page.goto("/settings/support-access");
  await expect(page.getByRole("heading", { name: "Support access", level: 1 })).toBeVisible();
  await expect(page.getByRole("button", { name: "Grant access" })).toBeVisible();
  await page.screenshot({
    path: `e2e/screenshots/support-${testInfo.project.name}.png`,
    fullPage: true,
  });
});

test("invite → accept → sign in → 2FA completes", async ({ page }) => {
  await page.goto("/invite?token=test-token");
  await expect(page.getByRole("heading", { name: "Accept your invitation" })).toBeVisible();
  await page.getByLabel("Your name").fill("New Hire");
  await page.getByLabel("Password", { exact: true }).fill("a-strong-passphrase");
  await page.getByLabel("Confirm password").fill("a-strong-passphrase");
  await page.getByRole("button", { name: "Create account" }).click();

  await expect(page).toHaveURL(/\/signin$/);
  await page.getByLabel("Email").fill("new.hire@example.com");
  await page.getByLabel("Password", { exact: true }).fill("a-strong-passphrase");
  await page.getByRole("button", { name: "Sign in" }).click();

  await expect(page).toHaveURL(/\/two-factor$/);
  await page.getByLabel("Authentication code").fill("123456");
  await page.getByRole("button", { name: "Verify" }).click();

  await expect(page).toHaveURL(/\/dashboard$/);
});

test("invite dialog is reachable and operable by keyboard", async ({ page }) => {
  await page.goto("/settings/users");
  const invite = page.getByRole("button", { name: "Invite user" });
  await invite.focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("dialog");
  await expect(dialog).toBeVisible();
  await expect(dialog.getByRole("heading", { name: "Invite a user" })).toBeVisible();
  // The email field is focusable and fillable from the keyboard.
  await dialog.getByLabel("Email").fill("keyboard@example.com");
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
});
