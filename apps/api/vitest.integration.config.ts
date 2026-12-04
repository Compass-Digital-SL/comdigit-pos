import { defineConfig } from "vitest/config";

/**
 * Integration test run: real Postgres 18 required (docker-compose.dev.yml
 * locally, a service container in CI). Standalone so only `*.integration.
 * test.ts` files run. Each file provisions and drops its own customer
 * database(s) via `@comdigit/db/testing`, so files run serially.
 */
export default defineConfig({
  test: {
    environment: "node",
    include: ["src/**/*.integration.test.ts"],
    fileParallelism: false,
    testTimeout: 60_000,
    hookTimeout: 60_000,
  },
});
