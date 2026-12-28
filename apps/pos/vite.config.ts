import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * POS web/PWA build (T21). The same bundle is loaded by the Tauri WebView
 * (desktop) and served as a PWA. The PWA manifest and a hand-written service
 * worker live in `public/` (copied verbatim to `dist/`) — no build-time PWA
 * plugin, so the offline cache strategy stays explicit and auditable.
 */
export default defineConfig({
  plugins: [react()],
  // Relative base so the bundle also works when loaded from the Tauri
  // `tauri://localhost` origin, not just an HTTP root.
  base: "./",
  build: {
    target: "es2023",
    sourcemap: true,
    // Keep the shell lean; the sale-path code (T22) will budget-split later.
    chunkSizeWarningLimit: 600,
  },
  server: { port: 5174 },
});
