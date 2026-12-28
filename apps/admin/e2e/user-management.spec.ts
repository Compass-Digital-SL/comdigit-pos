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

test("editing roles keeps and changes where each role applies", async ({ page }, testInfo) => {
  const cashier = "10000000-0000-0000-0000-000000000002";
  const main = "00000000-0000-0000-0000-0000000000b1";
  const branch = "00000000-0000-0000-0000-0000000000b2";
  const dialog = page.getByRole("dialog");
  const open = async () => {
    await page
      .getByRole("row", { name: /carl@example\.com/ })
      .getByRole("button", { name: "Roles" })
      .click();
    await expect(dialog.getByRole("checkbox", { name: /Main Store/ })).toBeChecked();
  };
  const save = async () => {
    const sent = page.waitForRequest((r) => r.method() === "PUT" && r.url().endsWith("/roles"));
    await dialog.getByRole("button", { name: "Save" }).click();
    const { roles } = (await sent).postDataJSON();
    await expect(dialog).toBeHidden();
    return roles;
  };
  await page.goto("/settings/users");

  // Saving without a change must not widen a limited role to every location.
  await open();
  await page.screenshot({ path: `e2e/screenshots/user-roles-${testInfo.project.name}.png` });
  expect(await save()).toEqual([{ roleId: cashier, locationId: main }]);

  await open();
  await dialog.getByRole("checkbox", { name: /Branch One/ }).check();
  expect(await save()).toEqual([
    { roleId: cashier, locationId: main },
    { roleId: cashier, locationId: branch },
  ]);

  // Clearing the last location is not "everywhere": it has to be chosen.
  await open();
  await dialog.getByRole("checkbox", { name: /Main Store/ }).uncheck();
  await expect(dialog.getByRole("button", { name: "Save" })).toBeDisabled();
  await dialog.getByRole("button", { name: "Cancel" }).click();
  await open(); // the cancelled change is gone
  await dialog.getByRole("checkbox", { name: "All locations" }).check();
  expect(await save()).toEqual([{ roleId: cashier, locationId: null }]);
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
