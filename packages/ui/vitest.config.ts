import { defineConfig, mergeConfig } from "vitest/config";
import base from "../../packages/config/vitest.base.mjs";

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
