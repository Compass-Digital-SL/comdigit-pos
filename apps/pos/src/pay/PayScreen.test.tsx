import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { createPosRuntime } from "../app/runtime.js";
import { RuntimeProvider } from "../app/runtime-context.js";
import { computeTotals } from "../sell/cart-store.js";
import { createDefaultSellData, type SellData, SellDataProvider } from "../sell/sell-context.js";
import type { SaleDraft, SaleLine } from "../sell/types.js";
import { PayScreen } from "./PayScreen.js";
import type { SaleCompleteCommand } from "./pay-store.js";

const CUR = "LKR";

function line(over: Partial<SaleLine> = {}): SaleLine {
  return {
    lineId: "l1",
    variantId: "11111111-1111-7111-8111-111111111111",
    productId: null,
    categoryId: null,
    name: "Cola",
    unitId: "piece",
    unitLabel: "pc",
    factorMilli: 1000n,
    basePriceMinor: 15_000, // 150.00
    taxClassId: null,
    mrpMinor: null,
    rxOnly: false,
    serialType: "none",
    batchTracked: false,
    sellByDecimal: false,
    qtyMilli: 1000n,
    serials: [],
    batch: [],
    overrides: [],
    ...over,
  };
}

function renderPay(
  opts: { draft?: SaleDraft; over?: Partial<SellData>; onDone?: (completed: boolean) => void } = {},
) {
  const draft: SaleDraft = opts.draft ?? { currency: CUR, lines: [line()] };
  const runtime = createPosRuntime();
  const data = createDefaultSellData({
    terminalId: "33333333-3333-7333-8333-333333333333",
    locationId: "44444444-4444-7444-8444-444444444444",
    newId: (() => {
      let n = 0;
      return () => `00000000-0000-7000-8000-00000000000${(n++).toString(16)}`;
    })(),
    ...opts.over,
  });
  const totals = computeTotals(draft, data.pricing);
  const onDone = opts.onDone ?? vi.fn();
  render(
    <RuntimeProvider value={runtime}>
      <SellDataProvider value={data}>
        <PayScreen draft={draft} totals={totals} onDone={onDone} />
      </SellDataProvider>
    </RuntimeProvider>,
  );
  return { user: userEvent.setup(), data, onDone };
}

describe("PayScreen — keyboard-only completion", () => {
  it("takes exact cash and completes, committing the sale and showing no change", async () => {
    const commitSale = vi.fn().mockResolvedValue(undefined);
    const { user, onDone } = renderPay({ over: { commitSale } });

    expect(screen.getByTestId("pay-remaining").textContent ?? "").toContain("150.00");
    await user.keyboard("x"); // exact remaining as cash
    await waitFor(() =>
      expect(screen.getByTestId("pay-remaining").textContent ?? "").toContain("0.00"),
    );

    await user.keyboard("{Enter}"); // complete
    await waitFor(() => expect(commitSale).toHaveBeenCalledTimes(1));
    const command = commitSale.mock.calls[0]?.[0] as SaleCompleteCommand;
    expect(command.type).toBe("sale.complete");
    expect(command.payload.totals.payableMinor).toBe(15_000);
    expect(command.payload.tenders[0]?.kind).toBe("cash");

    // The done dialog shows, then Enter returns a fresh cart.
    expect(await screen.findByRole("button", { name: "New sale" })).toBeTruthy();
    await user.keyboard("{Enter}");
    expect(onDone).toHaveBeenCalledWith(true);
  });

  it("gives change when cash over-tenders", async () => {
    const { user } = renderPay();
    await user.keyboard("c"); // cash dialog, default remaining
    const dialog = await screen.findByRole("dialog");
    const amount = within(dialog).getByLabelText("Amount");
    await user.clear(amount);
    await user.type(amount, "200.00{Enter}");
    await waitFor(() =>
      expect(screen.getByTestId("pay-change").textContent ?? "").toContain("50.00"),
    );
  });

  it("blocks completion while a card tender is uncertain (ADR-0011)", async () => {
    const commitSale = vi.fn();
    const { user } = renderPay({ over: { commitSale } });
    await user.keyboard("k"); // card dialog
    await screen.findByRole("dialog");
    await user.click(screen.getByRole("button", { name: "Result unknown" }));
    await user.keyboard("{Enter}"); // attempt complete
    expect((await screen.findByRole("status")).textContent ?? "").toMatch(/resolve/i);
    expect(commitSale).not.toHaveBeenCalled();
  });
});

describe("PayScreen — manager override audit (security.md)", () => {
  it("records the override and commits the card when an authorised manager approves it", async () => {
    const recordOverride = vi.fn();
    const verifyManagerPin = vi.fn().mockResolvedValue({
      staffId: "mgr-1",
      permissions: new Set(["payments.card_override"]),
    });
    const { user } = renderPay({
      over: { recordOverride, verifyManagerPin, now: () => "2026-12-31T00:00:00.000Z" },
    });

    await user.keyboard("k"); // card dialog
    const card = await screen.findByRole("dialog");
    // Approve with no evidence (no approval code / last4) → manager override.
    await user.click(within(card).getByRole("button", { name: "Approved" }));
    const override = await screen.findByRole("dialog");
    await user.type(within(override).getByLabelText("Manager PIN"), "4321");
    await user.click(within(override).getByRole("button", { name: "Authorise" }));

    await waitFor(() => expect(recordOverride).toHaveBeenCalledTimes(1));
    const payload = recordOverride.mock.calls[0]?.[0] as { action: string; authorisedBy: string };
    expect(payload.action).toBe("payments.card_override");
    expect(payload.authorisedBy).toBe("mgr-1");
    // The card tender was committed for the full remaining.
    await waitFor(() =>
      expect(screen.getByTestId("pay-remaining").textContent ?? "").toContain("0.00"),
    );
  });

  it("refuses the override — and records nothing — when the PIN lacks the permission", async () => {
    const recordOverride = vi.fn();
    const verifyManagerPin = vi.fn().mockResolvedValue({
      staffId: "cashier-9",
      permissions: new Set<string>(), // valid PIN, but no override permission
    });
    const { user } = renderPay({ over: { recordOverride, verifyManagerPin } });

    await user.keyboard("k");
    const card = await screen.findByRole("dialog");
    await user.click(within(card).getByRole("button", { name: "Approved" }));
    const override = await screen.findByRole("dialog");
    await user.type(within(override).getByLabelText("Manager PIN"), "0000");
    await user.click(within(override).getByRole("button", { name: "Authorise" }));

    expect((await screen.findByRole("status")).textContent ?? "").toMatch(/manager|PIN/i);
    expect(recordOverride).not.toHaveBeenCalled();
    // The card was never committed — the full amount is still outstanding.
    expect(screen.getByTestId("pay-remaining").textContent ?? "").toContain("150.00");
  });
});

describe("PayScreen — card recovery (ADR-0011)", () => {
  it("will not let an approved card be abandoned", async () => {
    const onDone = vi.fn();
    const { user } = renderPay({ onDone });
    await user.keyboard("k");
    const dialog = await screen.findByRole("dialog");
    await user.type(within(dialog).getByLabelText("Approval code"), "AUTH123");
    await user.type(within(dialog).getByLabelText("Card last 4 digits"), "4242");
    await user.click(within(dialog).getByRole("button", { name: "Approved" }));
    // The card is approved; Escape must not abandon the sale.
    await user.keyboard("{Escape}");
    expect((await screen.findByRole("status")).textContent ?? "").toMatch(/cannot be abandoned/i);
    expect(onDone).not.toHaveBeenCalled();
  });
});
