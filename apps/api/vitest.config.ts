import { defineConfig, mergeConfig } from "vitest/config";
import base from "../../packages/config/vitest.base.mjs";

/**
 * Default (unit) test run. Integration tests that need a real Postgres live in
 * `*.integration.test.ts` and are excluded here so `pnpm verify` stays DB-free;
 * they run via `pnpm --filter api test:integration`.
 */
export default mergeConfig(
  base,
  defineConfig({
    test: {
      include: ["src/**/*.{test,spec}.ts"],
      exclude: ["src/**/*.integration.test.ts", "dist/**", "node_modules/**"],
    },
  }),
);
