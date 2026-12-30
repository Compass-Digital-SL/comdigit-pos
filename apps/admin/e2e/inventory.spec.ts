import { expect, request, test } from "@playwright/test";

// The three viewport projects share one mock-API process, so clear its in-memory
// transfer/stock-count stores before each test to keep them isolated.
test.beforeEach(async () => {
  const mockPort = process.env.MOCK_API_PORT ?? "4100";
  const ctx = await request.newContext();
  await ctx.post(`http://localhost:${mockPort}/__test__/reset`).catch(() => undefined);
  await ctx.dispose();
});

/**
 * Inventory admin UI (T19): the transfers flow and the stock-take camera count,
 * exercised at all three viewport projects (phone/tablet/desktop) so the
 * screenshots cover the responsive layouts. Backed by the in-memory mock API.
 *
 * The camera count stubs `getUserMedia` + `BarcodeDetector` (acceptance: "a camera
 * count … with a mocked camera") so the scan → +1 → merge → submit pipeline runs
 * headless. The 200-item throughput and the ≤ 300 ms-per-scan budget are checked on
 * the identical scan handler via the HID/keyboard path, which is how a desktop
 * stock-take is counted and avoids a 30 s camera-tick wait.
 */

test("transfers: create a draft, send it, then receive it", async ({ page }, testInfo) => {
  await page.goto("/inventory/transfers");
  await expect(page.getByRole("heading", { name: "Transfers" })).toBeVisible();

  // A reference unique to this test, so the row can be found regardless of any
  // other transfers the shared mock may hold.
  const ref = `TR-${testInfo.project.name}-${Date.now()}`;

  await page.getByRole("button", { name: "New transfer" }).click();
  await page.getByLabel("Reference").fill(ref);
  // Add a line by typing a code (resolved by the mock), then create.
  await page.getByLabel("Scan a barcode or type a code").fill("4006381333931");
  await page.getByRole("button", { name: "Add line" }).click();
  await expect(page.getByText(/Item 3931/)).toBeVisible();
  await page.getByRole("button", { name: "Create draft" }).click();

  // Reopen the created transfer (found by its reference) and send it.
  await page.getByRole("row").filter({ hasText: ref }).getByRole("button").first().click();
  await page.getByRole("button", { name: "Send" }).click();
  await expect(page.getByRole("heading", { name: /— sent/ })).toBeVisible();

  // Receive the outstanding quantity → status becomes received.
  await page.getByRole("button", { name: /Receive/ }).click();
  await expect(page.getByRole("heading", { name: /— received/ })).toBeVisible();

  await page.screenshot({
    path: `e2e/screenshots/inventory-transfers-${testInfo.project.name}.png`,
    fullPage: true,
  });
});

test("stock-take: freeze, count (mocked camera + HID), review, approve", async ({
  page,
}, testInfo) => {
  // Stub the camera so CameraScanner starts and emits queued codes.
  await page.addInitScript(() => {
    const w = window as unknown as {
      __scanQueue: string[];
      BarcodeDetector: unknown;
    };
    w.__scanQueue = [];
    // Install the fake native detector FIRST so CameraScanner prefers it (no WASM).
    class FakeDetector {
      static getSupportedFormats() {
        return Promise.resolve(["ean_13"]);
      }
      detect() {
        const code = w.__scanQueue.shift();
        return Promise.resolve(code ? [{ rawValue: code, format: "ean_13" }] : []);
      }
    }
    w.BarcodeDetector = FakeDetector;
    // A real MediaStream so `video.srcObject = stream` is accepted.
    const canvas = document.createElement("canvas");
    canvas.width = 2;
    canvas.height = 2;
    const stream = (canvas as HTMLCanvasElement).captureStream(1);
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: { getUserMedia: async () => stream },
    });
    // Headless Chromium never resolves <video>.play() for a canvas-captureStream,
    // which would leave the scanner stuck in "starting" and never decode. Stub it.
    HTMLMediaElement.prototype.play = () => Promise.resolve();
    // The decode loop gates on `video.readyState >= 2`; force it so detect() runs.
    for (const proto of [HTMLVideoElement.prototype, HTMLMediaElement.prototype]) {
      try {
        Object.defineProperty(proto, "readyState", { configurable: true, get: () => 4 });
        break;
      } catch {
        /* try the next prototype */
      }
    }
  });

  await page.goto("/inventory/stock-takes");
  await expect(page.getByRole("heading", { name: "Stock-takes" })).toBeVisible();

  const ref = `SC-${testInfo.project.name}-${Date.now()}`;
  await page.getByRole("button", { name: "New stock-take" }).click();
  await page.getByLabel("Reference").fill(ref);
  await page.getByRole("button", { name: "Create draft" }).click();

  // Open it (found by its reference) and freeze.
  await page
    .getByRole("row")
    .filter({ hasText: ref })
    .getByRole("button", { name: "Count" })
    .click();
  await page.getByRole("button", { name: /Freeze/ }).click();
  await expect(page.getByRole("heading", { name: /— counting/ })).toBeVisible();

  // HID / keyboard path: 200 scans across a handful of codes, timed per scan.
  const input = page.getByLabel("Scanner / keyboard");
  const codes = Array.from({ length: 200 }, (_, i) => `49${String(i % 5).padStart(11, "0")}`);
  const start = Date.now();
  for (const code of codes) {
    await input.fill(code);
    await input.press("Enter");
  }
  const perScan = (Date.now() - start) / codes.length;
  // The scan → +1 handler itself is well under the 300 ms budget (local, no network).
  expect(perScan).toBeLessThan(300);
  // Five distinct codes → five tally rows, 40 each.
  const tally = page.getByRole("list", { name: "My tally" });
  await expect(tally.getByRole("listitem")).toHaveCount(5);

  // Camera path: queue a code, start the mocked camera; the decode loop emits it.
  await page.evaluate(() => {
    (window as unknown as { __scanQueue: string[] }).__scanQueue.push("4900000000099");
  });
  await page.getByRole("button", { name: "Camera scan" }).click();
  await expect(tally.getByRole("listitem")).toHaveCount(6, { timeout: 10_000 });
  // Stop the continuous camera loop before submitting (as a counter would).
  await page.getByRole("button", { name: "Stop scanning" }).click();

  // Submit the tally; on success the local tally clears — wait for that before
  // advancing so the entries POST lands before the status transitions.
  await page.getByRole("button", { name: "Submit my count" }).click();
  await expect(tally.getByRole("listitem")).toHaveCount(0);

  // Two more scans of a submitted product continue from its 40, not from zero. The
  // number cannot be edited until the lookup has added the 40.
  let finishLookup = () => {};
  const held = new Promise<void>((done) => {
    finishLookup = done;
  });
  await page.route("**/barcodes/resolve*", async (route) => {
    await held;
    await route.continue();
  });
  for (let i = 0; i < 2; i++) {
    await input.fill(codes[0] as string);
    await input.press("Enter");
  }
  const again = tally.getByRole("spinbutton");
  await expect(again).toBeDisabled();
  finishLookup();
  await expect(again).toHaveValue("42");
  await page.getByRole("button", { name: "Submit my count" }).click();
  await expect(tally.getByRole("listitem")).toHaveCount(0);
  await expect(page.getByRole("cell", { name: "42", exact: true }).first()).toBeVisible();

  // Approval waits for review, and says what happens to the product nobody counted.
  await expect(page.getByRole("button", { name: "Approve variance" })).toHaveCount(0);
  await page.getByRole("button", { name: "Send to review" }).click();
  await expect(page.getByRole("heading", { name: /— review/ })).toBeVisible();
  await expect(page.getByRole("cell", { name: "Not counted" })).toBeVisible();
  await expect(page.getByText("1 product was not counted.")).toBeVisible();
  await page.getByRole("checkbox", { name: /set their stock to zero/ }).check();
  await page.getByRole("button", { name: "Approve variance" }).click();
  await expect(page.getByRole("heading", { name: /— approved/ })).toBeVisible();
  await expect(page.getByRole("cell", { name: "-7", exact: true })).toBeVisible();

  await page.screenshot({
    path: `e2e/screenshots/inventory-stock-take-${testInfo.project.name}.png`,
    fullPage: true,
  });
});
