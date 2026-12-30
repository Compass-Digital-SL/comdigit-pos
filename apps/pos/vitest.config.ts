import { defineConfig, mergeConfig } from "vitest/config";
import base from "../../packages/config/vitest.base.mjs";

/**
 * POS tests. Pure modules (scanner, sync, storage, cart logic) are node-safe, but
 * the selling-screen component tests (T22) render React in jsdom, so the whole
 * package runs under jsdom with a DOM setup — jsdom is a superset for the pure
 * `.ts` tests. `.tsx` tests are included alongside `.ts`.
 */
export default mergeConfig(
  base,
  defineConfig({
    test: {
      environment: "jsdom",
      include: ["src/**/*.{test,spec}.{ts,tsx}"],
      setupFiles: ["./src/test/setup.ts"],
    },
  }),
);
