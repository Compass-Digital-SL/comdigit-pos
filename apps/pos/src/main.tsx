import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { router } from "./app/router.js";
import { createPosRuntime } from "./app/runtime.js";
import { RuntimeProvider } from "./app/runtime-context.js";
import { createDefaultSellData, SellDataProvider } from "./sell/sell-context.js";
import "./app/app.css";

const runtime = createPosRuntime();

// The selling-screen data seam (T22). The in-memory product index starts empty;
// populating it from the sync snapshot/pull is a follow-up (the sync client holds
// the rows). Pricing, operator permissions and the business date are wired from
// settings/auth in later tasks; the safe defaults keep the screen usable now.
const sellData = createDefaultSellData();

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("POS shell: missing #root element.");

createRoot(rootEl).render(
  <StrictMode>
    <RuntimeProvider value={runtime}>
      <SellDataProvider value={sellData}>
        <RouterProvider router={router} />
      </SellDataProvider>
    </RuntimeProvider>
  </StrictMode>,
);

// Register the PWA service worker (offline app shell). Failures are non-fatal:
// the desktop Tauri build does not use it and selling never depends on it.
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    void navigator.serviceWorker.register("./sw.js").catch(() => undefined);
  });
}
