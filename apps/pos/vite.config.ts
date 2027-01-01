import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

/**
 * POS web/PWA build (T21). The same bundle is loaded by the Tauri WebView
 * (desktop) and served as a PWA. The PWA manifest and a hand-written service
 * worker live in `public/` (copied verbatim to `dist/`) — no build-time PWA
 * plugin, so the offline cache strategy stays explicit and auditable.
 */
// OPFS `FileSystemSyncAccessHandle` and the SQLite-WASM `opfs-sahpool` VFS
// (the PWA store, ADR-0006) require a cross-origin-isolated context. The dev
// server sets COOP/COEP; the deployed PWA ships the same via `public/_headers`.
const crossOriginIsolation = {
  "Cross-Origin-Opener-Policy": "same-origin",
  "Cross-Origin-Embedder-Policy": "require-corp",
};

export default defineConfig({
  plugins: [react()],
  // Relative base so the bundle also works when loaded from the Tauri
  // `tauri://localhost` origin, not just an HTTP root.
  base: "./",
  // SQLite-WASM ships its own `.wasm`; let Vite serve it rather than pre-bundle.
  // The target matches `build.target`: the pinned esbuild cannot lower destructuring
  // to Vite's older dev default, which stops the dev server on the first page load.
  optimizeDeps: {
    exclude: ["@sqlite.org/sqlite-wasm"],
    esbuildOptions: { target: "es2023" },
  },
  worker: { format: "es" },
  build: {
    target: "es2023",
    sourcemap: true,
    // Keep the shell lean; the sale-path code (T22) will budget-split later.
    chunkSizeWarningLimit: 600,
  },
  server: { port: 5174, headers: crossOriginIsolation },
  preview: { headers: crossOriginIsolation },
});
