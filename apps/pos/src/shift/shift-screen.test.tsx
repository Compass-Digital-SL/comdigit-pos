import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createPosRuntime } from "../app/runtime.js";
import { RuntimeProvider } from "../app/runtime-context.js";
import { ProductIndex } from "../scanner/product-index.js";
import { SellingScreen } from "../sell/SellingScreen.js";
import { createDefaultSellData, type SellData, SellDataProvider } from "../sell/sell-context.js";
import { ShiftStore } from "./shift-store.js";
import { openShiftStore, TEST_TERMINAL_ID } from "./test-fixtures.js";

/** T25: the shift flow on the selling screen, by keyboard. */

const BARCODE = "4006381333931";

function setup(permissions: string[], over: Partial<SellData> = {}) {
  const index = new ProductIndex();
  index.load([
    {
      variantId: "cola",
      productId: "p-cola",
      name: "Cola",
      taxClassId: null,
      categoryId: null,
      mrpMinor: null,
      rxOnly: false,
      serialType: "none",
      batchTracked: false,
      sellByDecimal: false,
      units: [{ unitId: "pc", unitLabel: "pc", factorMilli: 1000n, unitPriceMinor: 15_000 }],
      barcodes: [{ code: BARCODE, unitId: "pc" }],
    },
  ]);
  const commitShift = vi.fn<SellData["commitShift"]>().mockResolvedValue(undefined);
  const commitSale = vi.fn<SellData["commitSale"]>().mockResolvedValue(undefined);
  const recordOverride = vi.fn();
  const data = createDefaultSellData({
    index,
    terminalId: TEST_TERMINAL_ID,
    businessDate: "2026-12-31",
    operator: {
      staffId: "cashier-1",
      permissions: new Set(permissions),
      discountCeiling: { maxLinePpm: 0, maxOrderPpm: 0 },
    },
    verifyManagerPin: async (pin) =>
      pin === "9999"
        ? {
            staffId: "mgr-1",
            permissions: new Set(["cash.no_sale", "cash.movement", "cash.reconcile"]),
          }
        : null,
    recordOverride,
    shift: openShiftStore(),
    commitShift,
    commitSale,
    ...over,
  });
  const view = render(
    <RuntimeProvider value={createPosRuntime()}>
      <SellDataProvider value={data}>
        <SellingScreen />
      </SellDataProvider>
    </RuntimeProvider>,
  );
  return { ...view, data, commitShift, commitSale, recordOverride, user: userEvent.setup() };
}

const CASHIER = ["sales.sell", "shift.open"];

describe("opening", () => {
  it("asks for a shift before a sale can be paid, then stamps the sale with it", async () => {
    const { user, data, commitShift, commitSale } = setup(CASHIER, {
      shift: new ShiftStore(),
      businessDate: "2026-12-31",
    });
    await user.keyboard(`${BARCODE}{Enter}`);
    await screen.findByTestId("cart-line");
    await user.keyboard("{F12}");
    await user.type(await screen.findByLabelText("Opening float"), "1000");
    const date = screen.getByLabelText("Business date");
    await user.clear(date);
    await user.type(date, "2026-12-30");
    await user.click(screen.getByRole("button", { name: "Open shift" }));
    await waitFor(() => expect(commitShift).toHaveBeenCalledTimes(1));
    expect(commitShift.mock.calls[0]?.[0]).toMatchObject({
      type: "shift.open",
      payload: { floatMinor: 100_000, businessDate: "2026-12-30", openedBy: "cashier-1" },
    });

    await user.keyboard("{F12}");
    await user.keyboard("x{Enter}");
    await waitFor(() => expect(commitSale).toHaveBeenCalledTimes(1));
    expect(commitSale.mock.calls[0]?.[0].payload).toMatchObject({
      shiftId: data.shift.getState().open?.shiftId,
      businessDate: "2026-12-30",
    });
  });

  it("keeps the shift closed when the command cannot be saved", async () => {
    const { user, data } = setup(CASHIER, {
      shift: new ShiftStore(),
      commitShift: async () => {
        throw new Error("disk full");
      },
    });
    await user.keyboard("{Alt>}s{/Alt}");
    await user.keyboard("1");
    await user.type(await screen.findByLabelText("Opening float"), "0");
    await user.click(screen.getByRole("button", { name: "Open shift" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Not saved");
    expect(data.shift.getState().open).toBeNull();
  });
});

describe("no-sale (Ctrl+D)", () => {
  it("needs a manager when the cashier lacks the permission, and records who approved", async () => {
    const { user, commitShift, recordOverride } = setup(CASHIER);
    await user.keyboard("{Control>}d{/Control}");
    const pin = await screen.findByLabelText("Manager PIN");
    expect(commitShift).not.toHaveBeenCalled();
    await user.type(pin, "0000{Enter}");
    expect(commitShift).not.toHaveBeenCalled();
    await user.clear(pin);
    await user.type(pin, "9999{Enter}");
    await waitFor(() => expect(commitShift).toHaveBeenCalledTimes(1));
    expect(recordOverride).toHaveBeenCalledWith(
      expect.objectContaining({ action: "cash.no_sale", authorisedBy: "mgr-1" }),
    );
    expect(commitShift.mock.calls[0]?.[0].payload).toMatchObject({
      kind: "no_sale",
      amountMinor: 0,
      actorId: "cashier-1",
      authorisedBy: "mgr-1",
    });
  });
});

describe("blind close", () => {
  async function openClose(user: ReturnType<typeof userEvent.setup>): Promise<HTMLElement> {
    await user.keyboard("{Alt>}s{/Alt}");
    await screen.findByRole("dialog");
    await user.keyboard("5");
    return screen.findByRole("dialog", { name: "Close shift" });
  }

  it("never shows the expected amount before the count is submitted", async () => {
    // The float (LKR 1,000.00) is the whole drawer, so that figure is the secret.
    const { user, container, commitShift } = setup(CASHIER);
    const secret = /1,?000\.00/;
    const visible = (): string => {
      // The LKR 1,000 note is a label of the count form, not a hint.
      const copy = container.cloneNode(true) as HTMLElement;
      for (const label of copy.querySelectorAll(".pos-shift__counts")) label.remove();
      return `${copy.textContent} ${[...container.querySelectorAll("input")].map((i) => i.value).join(" ")}`;
    };
    await openClose(user);
    expect(visible()).not.toMatch(secret);
    expect(visible()).not.toMatch(/expected/i);

    await user.type(screen.getByLabelText("LKR 500.00"), "1");
    expect(screen.getByTestId("counted-total").textContent).toBe("LKR 500.00");
    await user.click(screen.getByRole("button", { name: "Next: card check" }));
    await screen.findByText("Card check");
    expect(visible()).not.toMatch(secret);
    expect(visible()).not.toMatch(/expected|difference/i);
    expect(commitShift).not.toHaveBeenCalled();

    await user.click(screen.getByLabelText("No bank report"));
    await user.click(screen.getByRole("button", { name: "Close shift" }));
    const z = await screen.findByTestId("shift-report");
    expect(z.textContent).toMatch(/Expected cash.*1,000\.00/);
    expect(z.textContent).toMatch(/Difference.*-500\.00/);
    expect(commitShift.mock.calls[0]?.[0]).toMatchObject({
      type: "shift.close",
      payload: { countedMinor: 50_000, declared: { cash: { expectedMinor: 100_000 } } },
    });
  });

  it("keeps the X report, which shows the expected cash, behind a manager", async () => {
    const { user } = setup(CASHIER);
    await user.keyboard("{Alt>}s{/Alt}");
    await user.click(await screen.findByRole("button", { name: /X report/ }));
    expect(await screen.findByLabelText("Manager PIN")).toBeTruthy();
    expect(screen.queryByTestId("shift-report")).toBeNull();
    await user.type(screen.getByLabelText("Manager PIN"), "9999{Enter}");
    expect((await screen.findByTestId("shift-report")).textContent).toMatch(/Expected cash/);
  });

  it("will not close over an unfinished sale or an uncounted drawer", async () => {
    const { user } = setup(CASHIER);
    await openClose(user);
    await user.click(screen.getByRole("button", { name: "Next: card check" }));
    expect((await screen.findByRole("alert")).textContent).toContain("Enter the count");
    await user.keyboard("{Escape}");

    await user.click(document.querySelector(".pos-sell__scaninput") as HTMLElement);
    await user.keyboard(`${BARCODE}{Enter}`);
    await screen.findByTestId("cart-line");
    await user.keyboard("{Alt>}s{/Alt}");
    await screen.findByRole("dialog");
    await user.keyboard("5");
    expect((await screen.findByRole("status")).textContent).toContain("before closing");
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("imports the bank report, and rejects a broken file whole", async () => {
    const { user, commitShift } = setup(CASHIER);
    const dialog = await openClose(user);
    await user.type(within(dialog).getByLabelText("LKR 1,000.00"), "1");
    await user.click(screen.getByRole("button", { name: "Next: card check" }));
    // jsdom has no File.text().
    const file = (text: string): File =>
      Object.assign(new File([text], "bank.csv", { type: "text/csv" }), {
        text: async () => text,
      });
    const input = screen.getByLabelText("Import CSV");
    await user.upload(input, file("approval code,amount\nA1,10.00\nA2,oops\n"));
    expect((await screen.findByRole("alert")).textContent).toContain("Row 3");
    await user.upload(
      input,
      file("approval code,amount,card\nA1,10.00,411111******1111\nA2,2.50,2222\n"),
    );
    await screen.findByText(/2 lines/);
    await user.click(screen.getByRole("button", { name: "Close shift" }));
    await waitFor(() => expect(commitShift).toHaveBeenCalledTimes(1));
    expect(commitShift.mock.calls[0]?.[0].payload).toMatchObject({
      settlement: {
        source: "import",
        reportedMinor: 1_250,
        lines: [
          { approvalCode: "A1", last4: "1111", amountMinor: 1_000 },
          { approvalCode: "A2", last4: "2222", amountMinor: 250 },
        ],
      },
    });
    expect((await screen.findByTestId("card-result")).textContent).toContain("2 to review");
  });
});
