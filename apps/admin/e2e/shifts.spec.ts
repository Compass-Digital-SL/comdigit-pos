import type {
  CardSettlement,
  CardSettlementItem,
  CashMovement,
  ShiftDetail,
} from "@comdigit/contracts";
import { expect, type Page, test } from "@playwright/test";

/**
 * Back-office shifts (T25): variance list, Z report, card resolution, no-sales.
 * The shift API is stubbed per page, not in the shared mock API, so the viewport
 * projects that run at the same time cannot change each other's shift.
 */

const LOCATION_ID = "00000000-0000-0000-0000-0000000000b1";
const SHIFT_ID = "60000000-0000-0000-0000-000000000001";
const TERMINAL_ID = "61000000-0000-0000-0000-000000000001";
const cardItem = (
  n: number,
  status: CardSettlementItem["status"],
  approvalCode: string,
  posAmountMinor: number | null,
  bankAmountMinor: number | null,
): CardSettlementItem => ({
  id: `62000000-0000-0000-0000-00000000000${n}`,
  shiftId: SHIFT_ID,
  status,
  approvalCode,
  last4: "1111",
  posAmountMinor,
  bankAmountMinor,
  resolution: null,
  resolutionNote: null,
  resolvedAt: null,
});
const makeShift = (): ShiftDetail & { settlement: CardSettlement } => ({
  id: SHIFT_ID,
  terminalId: TERMINAL_ID,
  locationId: LOCATION_ID,
  businessDate: "2026-12-31",
  status: "closed",
  currency: "LKR",
  openedAt: "2026-12-31T02:30:00.000Z",
  openedBy: "cashier-1",
  closedAt: "2026-12-31T12:30:00.000Z",
  closedBy: "cashier-1",
  floatMinor: 100000,
  expectedMinor: 1215000,
  countedMinor: 1200000,
  varianceMinor: -15000,
  varianceFlagged: true,
  flags: ["cash_variance", "card_unmatched"],
  openCardItems: 2,
  lateCashMinor: 0,
  counts: [{ denominationMinor: 100000, quantity: 12 }],
  report: {
    currency: "LKR",
    salesCount: 42,
    grossMinor: 1615000,
    netMinor: 1500000,
    taxMinor: 115000,
    discountMinor: 20000,
    cashRoundingMinor: 0,
    tenders: [
      { kind: "cash", count: 39, amountMinor: 1150000 },
      { kind: "card", count: 3, amountMinor: 500000 },
    ],
    refundTenders: [],
    returnsCount: 0,
    returnsMinor: 0,
    reversalsCount: 0,
    reversalsMinor: 0,
    voidsCount: 2,
    noSaleCount: 1,
    cash: {
      floatMinor: 100000,
      salesMinor: 1150000,
      changeMinor: 35000,
      refundsMinor: 0,
      paidInMinor: 0,
      paidOutMinor: 0,
      expectedMinor: 1215000,
    },
  },
  settlement: {
    id: "63000000-0000-0000-0000-000000000001",
    source: "manual",
    reference: null,
    reportedMinor: 300000,
    bankTotalMinor: 300000,
    posTotalMinor: 500000,
    items: [
      cardItem(1, "uncertain", "A400", 200000, null),
      cardItem(2, "unmatched_bank", "B999", null, 100000),
      cardItem(3, "matched", "A100", 200000, 200000),
    ],
  },
});
const NO_SALE: CashMovement = {
  id: "64000000-0000-0000-0000-000000000001",
  shiftId: SHIFT_ID,
  terminalId: TERMINAL_ID,
  locationId: LOCATION_ID,
  businessDate: "2026-12-31",
  kind: "no_sale",
  amountMinor: 0,
  currency: "LKR",
  reason: null,
  actorId: "cashier-1",
  authorisedBy: null,
  authorised: false,
  saleId: null,
  returnId: null,
  occurredAt: "2026-12-31T05:00:00.000Z",
};

async function stubShiftApi(page: Page): Promise<void> {
  const shift = makeShift();
  await page.route(/\/bff\/(shifts|tenancy\/terminals)/, (route) => {
    const url = new URL(route.request().url());
    const path = url.pathname.replace("/bff", "");
    if (path === "/tenancy/terminals") {
      const terminal = { id: TERMINAL_ID, locationId: LOCATION_ID, kind: "desktop", code: "01" };
      return route.fulfill({
        json: { terminals: [{ ...terminal, name: "Front till", status: "active" }] },
      });
    }
    if (path === "/shifts/cash-movements") {
      return route.fulfill({ json: { movements: [NO_SALE], total: 1 } });
    }
    if (path === "/shifts") {
      const shown = url.searchParams.get("review") !== "cards" || shift.openCardItems > 0;
      return route.fulfill({ json: { shifts: shown ? [shift] : [], total: shown ? 1 : 0 } });
    }
    if (path === `/shifts/${SHIFT_ID}`) return route.fulfill({ json: { shift } });
    const item = shift.settlement.items.find((i) => path === `/shifts/card-items/${i.id}/resolve`);
    if (!item) return route.fulfill({ status: 404, json: { title: "Not found" } });
    const body = route.request().postDataJSON();
    Object.assign(item, { resolution: body.resolution, resolutionNote: body.note });
    shift.openCardItems -= 1;
    return route.fulfill({ json: { item } });
  });
}

test.beforeEach(({ page }) => stubShiftApi(page));

test("review a shift, print its Z and resolve the card items", async ({ page }, testInfo) => {
  await page.goto("/sales/shifts");
  await page.getByLabel("Show").selectOption("variance");
  const row = page.getByRole("row").filter({ hasText: "Front till" });
  await expect(row).toContainText("LKR -150.00");
  await row.getByRole("link", { name: "View" }).click();

  const report = page.getByRole("region", { name: "Z report" });
  await expect(report.getByRole("row", { name: /Expected cash/ })).toContainText("LKR 12,150.00");
  await expect(report.getByRole("row", { name: /Difference/ })).toContainText("LKR -150.00");
  await page.screenshot({
    path: `e2e/screenshots/shift-${testInfo.project.name}.png`,
    fullPage: true,
  });

  // Only the report prints.
  await page.emulateMedia({ media: "print" });
  await expect(report).toBeVisible();
  await expect(page.getByRole("heading", { name: "Card settlement" })).toBeHidden();
  await page.emulateMedia({ media: "screen" });

  // An uncertain tender is decided; an unmatched one is explained.
  for (const code of ["A400", "B999"]) {
    await page
      .getByRole("row")
      .filter({ hasText: code })
      .getByRole("button", { name: "Resolve" })
      .click();
    const dialog = page.getByRole("dialog");
    if (code === "A400") await dialog.getByLabel("Voided on the card machine").check();
    await dialog.getByLabel("What did you find?").fill("Checked with the bank");
    await dialog.getByRole("button", { name: "Resolve" }).click();
    await expect(dialog).toBeHidden();
  }
  await expect(page.getByRole("row").filter({ hasText: "A400" })).toContainText("Voided");
  await expect(page.getByRole("button", { name: "Resolve" })).toHaveCount(0);

  await page.getByRole("link", { name: "All shifts" }).click();
  await page.getByLabel("Show").selectOption("cards");
  await expect(page.getByText("No shifts to show.")).toBeVisible();
});

test("the cash movements page opens on no-sales and marks an unauthorised one", async ({
  page,
}) => {
  await page.goto("/sales/cash-movements");
  const row = page.getByRole("row").filter({ hasText: "Front till" });
  await expect(row).toContainText("No sale");
  await expect(row).toContainText("Not authorised");
});
