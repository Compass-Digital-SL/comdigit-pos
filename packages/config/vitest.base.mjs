import { defineConfig } from "vitest/config";

/**
 * Shared Vitest preset. Each package/app's `vitest.config.ts` merges this with
 * its own overrides via `mergeConfig`.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.{test,spec}.ts"],
    passWithNoTests: false,
    clearMocks: true,
    coverage: {
      provider: "v8",
      reporter: ["text", "html"],
    },
  },
});
