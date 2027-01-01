import { createRoot } from "react-dom/client";
import { createPosRuntime } from "./src/app/runtime.js";
import { RuntimeProvider } from "./src/app/runtime-context.js";
import { ProductIndex } from "./src/scanner/product-index.js";
import { SellingScreen } from "./src/sell/SellingScreen.js";
import { createDefaultSellData, SellDataProvider } from "./src/sell/sell-context.js";
import "./src/app/app.css";

/** Seeded selling screen for the Playwright E2E (T25). See sell-harness.html. */

declare global {
  interface Window {
    /** Every command the terminal committed, in order. */
    __commands: unknown[];
  }
}

window.__commands = [];
const record = async (command: unknown): Promise<void> => {
  window.__commands.push(command);
};

const index = new ProductIndex();
index.load([
  {
    variantId: "01900000-0000-7000-8000-000000000001",
    productId: "01900000-0000-7000-8000-000000000002",
    name: "Cola 400ml",
    taxClassId: null,
    categoryId: null,
    mrpMinor: null,
    rxOnly: false,
    serialType: "none",
    batchTracked: false,
    sellByDecimal: false,
    units: [{ unitId: "pc", unitLabel: "pc", factorMilli: 1000n, unitPriceMinor: 15_000 }],
    barcodes: [{ code: "4006381333931", unitId: "pc" }],
  },
]);

let receipt = 0;
const data = createDefaultSellData({
  index,
  terminalId: "01900000-0000-7000-8000-000000000003",
  locationId: "01900000-0000-7000-8000-000000000004",
  businessDate: "2026-12-31",
  operator: {
    staffId: "cashier-1",
    permissions: new Set(["sales.sell", "shift.open"]),
    discountCeiling: { maxLinePpm: 0, maxOrderPpm: 0 },
  },
  verifyManagerPin: async (pin) =>
    pin === "9999"
      ? {
          staffId: "manager-1",
          permissions: new Set(["cash.no_sale", "cash.movement", "cash.reconcile"]),
        }
      : null,
  nextReceiptSeq: () => ++receipt,
  commitSale: record,
  commitReturn: record,
  commitShift: record,
});

const root = document.getElementById("root");
if (!root) throw new Error("sell harness: missing #root");
createRoot(root).render(
  <RuntimeProvider value={createPosRuntime()}>
    <SellDataProvider value={data}>
      <SellingScreen />
    </SellDataProvider>
  </RuntimeProvider>,
);
