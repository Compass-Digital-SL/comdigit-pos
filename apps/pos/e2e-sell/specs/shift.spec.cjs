const { test, expect } = require("@playwright/test");

/** T25 acceptance: open → sell → blind close → card reconcile, by keyboard. */

const BARCODE = "4006381333931";

/** The page must not scroll sideways on any layout. */
async function expectNoOverflow(page) {
  const extra = await page.evaluate(
    () => document.documentElement.scrollWidth - document.documentElement.clientWidth,
  );
  expect(extra).toBeLessThanOrEqual(0);
}

async function addItem(page) {
  await page.locator(".pos-sell__scaninput").fill(BARCODE);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("cart-line")).toBeVisible();
}

test("a shift from opening to card reconciliation", async ({ page }) => {
  await page.goto("/sell-harness.html");
  await expect(page.locator(".pos-sell__scaninput")).toBeFocused();
  await expectNoOverflow(page);

  // Open: float LKR 1,000.
  await page.keyboard.press("Alt+s");
  await page.keyboard.press("1");
  await page.getByLabel("Opening float").fill("1000");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("Shift opened");

  // Cash sale: LKR 150, tendered 200, change 50.
  await addItem(page);
  await page.keyboard.press("F12");
  await page.keyboard.press("c");
  await page.getByRole("dialog").getByRole("textbox").fill("200");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("50.00");
  await page.keyboard.press("Enter");

  // Card sale: LKR 150, approval A1.
  await addItem(page);
  await page.keyboard.press("F12");
  await page.keyboard.press("k");
  await page.getByLabel("Approval code").fill("A1");
  await page.getByLabel("Card last 4 digits").fill("1111");
  await page.getByRole("button", { name: "Approved" }).click();
  await expect(page.getByRole("dialog")).toBeHidden();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog")).toContainText("No change due");
  await page.keyboard.press("Enter");

  // No-sale: refused to the cashier, authorised by the manager.
  await page.keyboard.press("Control+d");
  await page.getByLabel("Manager PIN").fill("9999");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status")).toContainText("Drawer opening recorded");

  // Blind close: count LKR 1,100 against an expected 1,150.
  await page.keyboard.press("Alt+s");
  await page.keyboard.press("5");
  const dialog = page.getByRole("dialog");
  await page.getByLabel("LKR 1,000.00").fill("1");
  await page.getByLabel("LKR 100.00").fill("1");
  await expect(page.getByTestId("counted-total")).toHaveText("LKR 1,100.00");
  await expect(dialog).not.toContainText("1,150.00");
  await expect(dialog).not.toContainText("Expected");
  await expectNoOverflow(page);
  await page.getByRole("button", { name: "Next: card check" }).click();

  // The bank report: the card sale, and one the POS never saw.
  for (const [code, last4, amount] of [
    ["A1", "1111", "150"],
    ["B9", "9999", "20"],
  ]) {
    await page.getByLabel("Approval code").fill(code);
    await page.getByLabel("Card last 4 digits").fill(last4);
    await page.getByLabel("Amount", { exact: true }).fill(amount);
    await page.keyboard.press("Enter");
  }
  await page.getByLabel("Total on the bank report").fill("170");
  await expect(dialog).not.toContainText("1,150.00");
  await expectNoOverflow(page);
  await page.getByRole("button", { name: "Close shift" }).click();

  // The Z: now the expected cash and the difference show.
  const z = page.getByTestId("shift-report");
  await expect(z.getByRole("row", { name: /Expected cash/ })).toContainText("1,150.00");
  await expect(z.getByRole("row", { name: /Difference/ })).toContainText("-50.00");
  await expect(page.getByTestId("card-result")).toContainText("1 matched");
  await expect(page.getByTestId("card-result")).toContainText("Not on the POS: B9");
  await expectNoOverflow(page);

  // Printing shows the report and nothing else.
  await page.emulateMedia({ media: "print" });
  await expect(z).toBeVisible();
  await expect(page.locator(".pos-sell__main")).toHaveCSS("visibility", "hidden");
  await page.emulateMedia({ media: "screen" });

  const commands = await page.evaluate(() => window.__commands);
  expect(commands.map((c) => c.type)).toEqual([
    "shift.open",
    "sale.complete",
    "sale.complete",
    "shift.cash_movement",
    "shift.close",
  ]);
  const shiftId = commands[0].payload.shiftId;
  expect(commands.every((c) => c.payload.shiftId === shiftId)).toBe(true);
  expect(commands[4].payload).toMatchObject({
    countedMinor: 110000,
    declared: { salesCount: 2, noSaleCount: 1, cash: { expectedMinor: 115000 } },
    settlement: { source: "manual", reportedMinor: 17000 },
  });
});
