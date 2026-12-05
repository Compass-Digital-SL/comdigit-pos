import { defineConfig } from "vitest/config";

/**
 * Integration test run: real Postgres 18 required (docker-compose.dev.yml
 * locally, a service container in CI). Standalone (not merged with the unit
 * preset) so only `*.integration.test.ts` files run. Each file provisions and
 * drops its own customer database(s), so files run serially to keep the cluster
 * predictable and the connection count low.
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
