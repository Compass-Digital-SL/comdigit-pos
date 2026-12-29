import { expect, type Page, test } from "@playwright/test";

/**
 * Catalog admin UI (T15), exercised at all three viewport projects
 * (phone/tablet/desktop) so the screenshots cover the responsive layouts the
 * acceptance criteria call for. Backed by the in-memory mock API.
 */

test("products list renders with search and the new-product action", async ({ page }, testInfo) => {
  await page.goto("/catalog");
  await expect(page.getByRole("heading", { name: "Products" })).toBeVisible();
  await expect(page.getByTestId("product-search")).toBeVisible();
  await expect(page.getByTestId("new-product")).toBeVisible();

  // Catalog sub-sections are reachable as tabs.
  const nav = page.getByRole("navigation", { name: "Catalog" });
  await expect(nav.getByRole("link", { name: "Categories" })).toBeVisible();

  await page.screenshot({
    path: `e2e/screenshots/catalog-products-${testInfo.project.name}.png`,
    fullPage: true,
  });
});

test("create a product, then add a variant and a barcode", async ({ page }, testInfo) => {
  await page.goto("/catalog/products/new");
  await expect(page.getByRole("heading", { name: "New product" })).toBeVisible();

  await page.getByLabel("SKU", { exact: true }).fill("WIDGET-1");
  await page.getByLabel("Name", { exact: true }).fill("Blue Widget");

  // Pharmacy fields/tab must stay hidden for a non-pharmacy tenant (AC: fields
  // appear only for enabled modules).
  await expect(page.getByRole("button", { name: "Pharmacy" })).toHaveCount(0);

  await page.getByRole("button", { name: "Save", exact: true }).click();

  // After create the editor reveals the product tabs.
  await expect(page.getByRole("button", { name: "Variants" })).toBeVisible();

  // Add a variant.
  await page.getByRole("button", { name: "Variants" }).click();
  await page.getByLabel("SKU", { exact: true }).fill("WIDGET-1-RED");
  await page.getByLabel("Variant name", { exact: true }).fill("Red");
  await page.getByRole("button", { name: "Add variant" }).click();
  await expect(page.getByText("Red")).toBeVisible();

  // Add a barcode.
  await page.getByRole("button", { name: "Barcodes" }).click();
  await page.getByLabel("Scan or type a barcode").fill("4006381333931");
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.getByText("4006381333931")).toBeVisible();

  await page.screenshot({
    path: `e2e/screenshots/catalog-editor-${testInfo.project.name}.png`,
    fullPage: true,
  });
});

test.describe("quick-add for a role limited to one location", () => {
  const locationId = "00000000-0000-0000-0000-0000000000b1";
  const limitTo = (page: Page, modules: string[]) =>
    page.route("**/bff/me/capabilities", async (route) => {
      const response = await route.fetch();
      const caps = await response.json();
      await route.fulfill({
        response,
        json: {
          ...caps,
          canSetDefaultPrices: false,
          modules: [...caps.modules.filter((m: string) => m !== "multi-location"), ...modules],
        },
      });
    });
  const fillAndSave = async (page: Page) => {
    await page.goto("/catalog/quick-add");
    await page.getByLabel("Product name").fill("Limited product");
    await page.getByRole("textbox", { name: "Price", exact: true }).fill("150");
    await page.getByRole("button", { name: "Save product" }).click();
  };

  test("saves the price at the active location", async ({ page }) => {
    await limitTo(page, ["multi-location"]);
    const priced = page.waitForRequest(
      (r) => r.method() === "POST" && r.url().endsWith("/pricing/prices"),
    );
    await fillAndSave(page);
    expect((await priced).postDataJSON()).toMatchObject({ locationId });
    await expect(page.getByText("Product added.").first()).toBeVisible();
  });

  test("creates nothing when no price could be set", async ({ page }) => {
    await limitTo(page, []);
    let created = false;
    page.on("request", (r) => {
      if (r.method() === "POST" && r.url().endsWith("/catalog/products")) created = true;
    });
    await fillAndSave(page);
    await expect(page.getByText("the product was not added").first()).toBeVisible();
    expect(created).toBe(false);
  });
});

test("phone quick-add screen renders name, price and save", async ({ page }, testInfo) => {
  await page.goto("/catalog/quick-add");
  await expect(page.getByRole("heading", { name: "Quick add product" })).toBeVisible();
  await expect(page.getByLabel("Product name")).toBeVisible();
  await expect(page.getByRole("button", { name: "Save product" })).toBeVisible();

  await page.screenshot({
    path: `e2e/screenshots/catalog-quick-add-${testInfo.project.name}.png`,
    fullPage: true,
  });
});
