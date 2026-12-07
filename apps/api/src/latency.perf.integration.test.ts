import { performance } from "node:perf_hooks";
import type { FastifyInstance } from "fastify";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "./app.js";
import type { AppConfig } from "./config.js";

/**
 * Hello-route latency baseline (acceptance: ≤ 5 ms p95 locally). Measures the
 * in-process handler + framework overhead for the liveness route over many
 * samples after a warmup. This is the baseline the performance budgets
 * (docs/architecture/performance-budgets.md, enforced from T42) build on; it is
 * not a network benchmark.
 */
let app: FastifyInstance;

const config: AppConfig = {
  nodeEnv: "test",
  isProduction: false,
  roles: ["api"],
  runsApi: true,
  runsWorker: false,
  host: "127.0.0.1",
  port: 0,
  logLevel: "silent",
  // No DB query on /healthz, so a placeholder URL (never connected) is fine.
  databaseUrl: "postgres://placeholder:placeholder@127.0.0.1:5432/placeholder",
  pgbossDatabaseUrl: "postgres://placeholder:placeholder@127.0.0.1:5432/placeholder",
  corsOrigins: [],
  cookieSecret: "test-cookie-secret-abcdef",
  bodyLimit: 1_048_576,
  auth: {
    appName: "COMDIGIT POS",
    secret: "test-auth-secret-abcdef0123456789",
    baseURL: "http://localhost:3000",
    basePath: "/api/auth",
    trustedOrigins: ["http://localhost:3000"],
    require2fa: false,
    totpIssuer: "COMDIGIT POS",
    breachedPasswordCheck: false,
    minPasswordLength: 10,
    sessionIdleTimeoutSeconds: 28_800,
    sessionAbsoluteTimeoutSeconds: 43_200,
    sessionRefreshSeconds: 3_600,
  },
  email: {
    provider: "capture",
    from: "no-reply@comdigit.test",
    smtpHost: "localhost",
    smtpPort: 1025,
    smtpSecure: false,
  },
  tenant: { tenantId: undefined, multiTenant: false },
  licencePublicKey: "u9DHFUpJHLdUZY7-f7Ssfqop7RTqnLdnlkVxA3mOV70",
};

beforeAll(async () => {
  ({ app } = await buildApp(config));
  await app.ready();
});

afterAll(async () => {
  await app?.close();
});

function percentile(sorted: number[], p: number): number {
  const idx = Math.min(sorted.length - 1, Math.floor((p / 100) * sorted.length));
  return sorted[idx] as number;
}

describe("hello-route latency", () => {
  it("serves /healthz at ≤ 5 ms p95", async () => {
    const warmup = 300;
    const samples = 3000;

    for (let i = 0; i < warmup; i++) {
      await app.inject({ method: "GET", url: "/healthz" });
    }

    const times: number[] = [];
    for (let i = 0; i < samples; i++) {
      const start = performance.now();
      await app.inject({ method: "GET", url: "/healthz" });
      times.push(performance.now() - start);
    }
    times.sort((a, b) => a - b);

    const p50 = percentile(times, 50);
    const p95 = percentile(times, 95);
    // eslint-disable-next-line no-console
    console.info(
      `hello-route latency: p50=${p50.toFixed(3)}ms p95=${p95.toFixed(3)}ms (n=${samples})`,
    );

    expect(p95).toBeLessThanOrEqual(5);
  }, 60_000);
});
