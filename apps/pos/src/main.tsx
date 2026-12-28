import { RouterProvider } from "@tanstack/react-router";
import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { router } from "./app/router.js";
import { createPosRuntime } from "./app/runtime.js";
import { RuntimeProvider } from "./app/runtime-context.js";
import "./app/app.css";

const runtime = createPosRuntime();

const rootEl = document.getElementById("root");
if (!rootEl) throw new Error("POS shell: missing #root element.");

createRoot(rootEl).render(
  <StrictMode>
    <RuntimeProvider value={runtime}>
      <RouterProvider router={router} />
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
