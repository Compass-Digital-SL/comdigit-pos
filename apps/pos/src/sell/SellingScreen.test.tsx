import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createPosRuntime } from "../app/runtime.js";
import { RuntimeProvider } from "../app/runtime-context.js";
import { type IndexVariant, ProductIndex } from "../scanner/product-index.js";
import { openShiftStore, TEST_SHIFT_ID } from "../shift/test-fixtures.js";
import type { Operator } from "./overrides.js";
import { SellingScreen } from "./SellingScreen.js";
import { createDefaultSellData, type SellData, SellDataProvider } from "./sell-context.js";

function v(over: Partial<IndexVariant> & Pick<IndexVariant, "variantId" | "name">): IndexVariant {
  return {
    productId: `p-${over.variantId}`,
    taxClassId: null,
    categoryId: null,
    mrpMinor: null,
    rxOnly: false,
    serialType: "none",
    batchTracked: false,
    sellByDecimal: false,
    units: [{ unitId: "piece", unitLabel: "pc", factorMilli: 1000n, unitPriceMinor: 15000 }],
    barcodes: [],
    ...over,
  };
}

function buildIndex(): ProductIndex {
  const idx = new ProductIndex();
  idx.load([
    v({
      variantId: "cola",
      name: "Coca-Cola 400ml",
      barcodes: [{ code: "4006381333931", unitId: "piece" }],
    }),
    v({
      variantId: "cable",
      name: "HDMI Cable",
      sellByDecimal: true,
      units: [{ unitId: "m", unitLabel: "m", factorMilli: 1000n, unitPriceMinor: 20000 }],
      barcodes: [{ code: "2000000000017", unitId: "m" }],
    }),
    v({
      variantId: "panadol",
      name: "Panadol 500mg",
      mrpMinor: 10000, // MRP Rs 100.00
      units: [{ unitId: "piece", unitLabel: "pc", factorMilli: 1000n, unitPriceMinor: 9000 }], // sells at Rs 90.00
      barcodes: [{ code: "2000000000024", unitId: "piece" }],
    }),
    v({
      variantId: "amoxil",
      name: "Amoxicillin 250mg",
      rxOnly: true,
      barcodes: [{ code: "2000000000031", unitId: "piece" }],
    }),
    v({
      variantId: "insulin",
      name: "Insulin Pen",
      batchTracked: true,
      barcodes: [{ code: "2000000000048", unitId: "piece" }],
    }),
  ]);
  return idx;
}

function renderScreen(over: Partial<SellData> = {}): {
  data: SellData;
  user: ReturnType<typeof userEvent.setup>;
} {
  const runtime = createPosRuntime();
  const data = createDefaultSellData({
    index: buildIndex(),
    asOf: "2026-12-30",
    shift: openShiftStore(),
    ...over,
  });
  render(
    <RuntimeProvider value={runtime}>
      <SellDataProvider value={data}>
        <SellingScreen />
      </SellDataProvider>
    </RuntimeProvider>,
  );
  return { data, user: userEvent.setup() };
}

function restrictedOperator(perms: string[], maxLinePpm = 50000): Operator {
  return {
    staffId: "cashier-1",
    permissions: new Set(perms),
    discountCeiling: { maxLinePpm, maxOrderPpm: 50000 },
  };
}

describe("SellingScreen — keyboard-only sale build-up", () => {
  it("scans an item and updates totals, then changes quantity via F3", async () => {
    const { user } = renderScreen();
    // The scan box holds focus; type a barcode and press Enter.
    await user.keyboard("4006381333931{Enter}");
    const line = await screen.findByTestId("cart-line");
    expect(line.textContent ?? "").toContain("Coca-Cola 400ml");
    expect(screen.getByTestId("grand-total").textContent ?? "").toContain("150.00");

    // F3 → quantity dialog; set 3.
    await user.keyboard("{F3}");
    const dialog = await screen.findByRole("dialog");
    const qty = within(dialog).getByRole("textbox");
    await user.clear(qty);
    await user.type(qty, "3{Enter}");
    await waitFor(() =>
      expect(screen.getByTestId("grand-total").textContent ?? "").toContain("450.00"),
    );
  });

  it("prices a decimal quantity (2.75 m cable) with no whole-unit error", async () => {
    const { user } = renderScreen();
    await user.keyboard("2000000000017{Enter}");
    await screen.findByTestId("cart-line");
    await user.keyboard("{F3}");
    const dialog = await screen.findByRole("dialog");
    const qty = within(dialog).getByRole("textbox");
    await user.clear(qty);
    await user.type(qty, "2.75{Enter}");
    // 20000 × 2.75 = 55000 → 550.00
    await waitFor(() =>
      expect(screen.getByTestId("grand-total").textContent ?? "").toContain("550.00"),
    );
  });
});

describe("SellingScreen — regulatory and override gates", () => {
  it("blocks a price override above the MRP (PH-2)", async () => {
    const { user } = renderScreen();
    await user.keyboard("2000000000024{Enter}"); // Panadol, MRP 100.00
    await screen.findByTestId("cart-line");
    await user.keyboard("{F4}");
    const price = await screen.findByLabelText("New unit price");
    await user.type(price, "150.00");
    await user.click(screen.getByRole("button", { name: "Apply" }));
    // The dialog stays open with an MRP error; the override is not applied.
    expect(await screen.findByRole("alert")).toBeTruthy();
    expect(screen.getByLabelText("New unit price")).toBeTruthy();
  });

  it("auto-FEFO skips an expired batch when adding a pharmacy item (offline)", async () => {
    const loadBatches = vi.fn().mockResolvedValue([
      { batchId: "expired", expiry: "2026-06-30", availableMilli: 5000n, mrpOverrideMinor: null },
      { batchId: "fresh", expiry: "2027-12-31", availableMilli: 5000n, mrpOverrideMinor: null },
    ]);
    const { user } = renderScreen({ loadBatches, blockExpired: true });
    await user.keyboard("2000000000048{Enter}"); // batch-tracked insulin
    const line = await screen.findByTestId("cart-line");
    await waitFor(() => expect(line.textContent ?? "").toContain("fresh"));
    expect(line.textContent ?? "").not.toContain("expired");
  });

  it("opens a manager override when a no-permission cashier adds an Rx item", async () => {
    const { user } = renderScreen({ operator: restrictedOperator([]) });
    await user.keyboard("2000000000031{Enter}"); // Rx-only amoxil
    expect(await screen.findByLabelText("Manager PIN")).toBeTruthy();
  });

  it("blocks payment on an Rx item with no prescription record", async () => {
    const { user } = renderScreen({ operator: restrictedOperator(["pharmacy.dispense_rx"]) });
    await user.keyboard("2000000000031{Enter}");
    // The Rx capture dialog opens; close it without capturing.
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByLabelText("Close"));
    await user.keyboard("{F12}"); // pay
    await waitFor(() =>
      expect(screen.getByRole("status").textContent ?? "").toMatch(/Rx record required/i),
    );
  });

  it("requires and records a manager override for a discount above the role limit", async () => {
    const recordOverride = vi.fn();
    const verifyManagerPin = vi.fn().mockResolvedValue({
      staffId: "mgr-1",
      permissions: new Set(["discount.line"]),
    });
    const { user } = renderScreen({
      operator: restrictedOperator(["discount.line"], 50000), // 5% ceiling
      verifyManagerPin,
      recordOverride,
    });
    await user.keyboard("4006381333931{Enter}");
    await screen.findByTestId("cart-line");
    await user.keyboard("{F5}"); // line discount
    const value = await screen.findByLabelText("Value");
    await user.type(value, "10"); // 10% > 5% ceiling
    await user.click(screen.getByRole("button", { name: "Apply" }));

    const pin = await screen.findByLabelText("Manager PIN");
    await user.type(pin, "1234{Enter}");
    await waitFor(() => expect(recordOverride).toHaveBeenCalledTimes(1));
    expect(recordOverride.mock.calls[0]?.[0]).toMatchObject({
      action: "discount.line",
      authorisedBy: "mgr-1",
    });
    // The discount is applied: 10% off 150.00 → 135.00.
    await waitFor(() =>
      expect(screen.getByTestId("grand-total").textContent ?? "").toContain("135.00"),
    );
  });
});

describe("SellingScreen — void, reverse and return (T24, keyboard-only)", () => {
  const loadedSale = {
    saleId: "11111111-1111-7111-8111-111111111111",
    terminalId: "term-a",
    locationId: "loc-a",
    changeMinor: 0,
    currency: "LKR",
    lines: [
      {
        lineNo: 1,
        variantId: "cola",
        name: "Coca-Cola 400ml",
        qtyMilli: 3000,
        netMinor: 45000,
        taxMinor: 0,
        grossMinor: 45000,
      },
    ],
    tenders: [{ kind: "cash" as const, amountMinor: 45000 }],
  };

  it("voids a non-empty cart before payment and audits it (Ctrl+Shift+V)", async () => {
    const recordVoidAudit = vi.fn();
    const { user } = renderScreen({
      operator: restrictedOperator(["sales.void"]),
      recordVoidAudit,
    });
    await user.keyboard("4006381333931{Enter}");
    await waitFor(() =>
      expect(screen.getByTestId("grand-total").textContent ?? "").toContain("150.00"),
    );
    await user.keyboard("{Control>}{Shift>}v{/Shift}{/Control}");
    await waitFor(() =>
      expect(screen.getByTestId("grand-total").textContent ?? "").toContain("0.00"),
    );
    expect(recordVoidAudit).toHaveBeenCalledWith({ lineCount: 1 });
  });

  it("reverses a looked-up sale through the F11 dialog", async () => {
    const commitReturn = vi.fn().mockResolvedValue(undefined);
    const loadSaleForReturn = vi.fn().mockResolvedValue(loadedSale);
    const { user } = renderScreen({
      operator: restrictedOperator(["sales.reverse"]),
      terminalId: "term-a",
      locationId: "loc-a",
      businessDate: "2026-12-30",
      loadSaleForReturn,
      commitReturn,
    });
    await user.keyboard("{F11}");
    const receipt = await screen.findByLabelText("Receipt number");
    await user.type(receipt, "MN-01-1{Enter}");
    await waitFor(() => expect(loadSaleForReturn).toHaveBeenCalled());
    await user.type(screen.getByLabelText("Reason for reversal"), "customer changed mind");
    await user.click(screen.getByRole("button", { name: "Reverse sale" }));
    await waitFor(() => expect(commitReturn).toHaveBeenCalled());
    const cmd = commitReturn.mock.calls[0]?.[0];
    if (!cmd) throw new Error("commitReturn not called");
    expect(cmd.type).toBe("sale.reverse");
    expect(cmd.payload.originalSaleId).toBe(loadedSale.saleId);
    expect(cmd.payload.refunds).toEqual([{ kind: "cash", amountMinor: 45000 }]);
    // Paid from the open shift, on its business date (C12).
    expect(cmd.payload).toMatchObject({ shiftId: TEST_SHIFT_ID, businessDate: "2026-12-31" });
  });

  it("completes a partial return through the F7 dialog with a cash refund", async () => {
    const commitReturn = vi.fn().mockResolvedValue(undefined);
    const loadSaleForReturn = vi.fn().mockResolvedValue(loadedSale);
    const { user } = renderScreen({
      operator: restrictedOperator(["sales.refund"]),
      terminalId: "term-a",
      locationId: "loc-a",
      businessDate: "2026-12-30",
      loadSaleForReturn,
      commitReturn,
    });
    await user.keyboard("{F7}");
    const receipt = await screen.findByLabelText("Receipt number");
    await user.type(receipt, "MN-01-1{Enter}");
    const qty = await screen.findByLabelText(/Return qty Coca-Cola/);
    await user.clear(qty);
    await user.type(qty, "1");
    await user.type(screen.getByLabelText("Reason for return"), "one damaged");
    await user.click(screen.getByRole("button", { name: "Complete return" }));
    await waitFor(() => expect(commitReturn).toHaveBeenCalled());
    const cmd = commitReturn.mock.calls[0]?.[0];
    if (!cmd) throw new Error("commitReturn not called");
    expect(cmd.type).toBe("return.complete");
    expect(cmd.payload.lines).toHaveLength(1);
    expect(cmd.payload.lines[0].qtyMilli).toBe(1000);
    // One of three units of a 45000 line → 15000 refunded in cash.
    expect(cmd.payload.refunds[0]).toEqual({ kind: "cash", amountMinor: 15000 });
  });
});
