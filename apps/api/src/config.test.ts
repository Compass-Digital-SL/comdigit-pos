import { describe, expect, it } from "vitest";
import { loadConfig } from "./config.js";

const base = { DATABASE_URL: "postgres://app:pw@localhost:5432/db_x" };

describe("loadConfig", () => {
  it("defaults to the api role", () => {
    const c = loadConfig(base as NodeJS.ProcessEnv);
    expect(c.roles).toEqual(["api"]);
    expect(c.runsApi).toBe(true);
    expect(c.runsWorker).toBe(false);
  });

  it("parses a comma list of roles and dedupes", () => {
    const c = loadConfig({ ...base, ROLE: "api,worker,api" } as NodeJS.ProcessEnv);
    expect(c.roles).toEqual(["api", "worker"]);
    expect(c.runsWorker).toBe(true);
  });

  it("rejects a missing DATABASE_URL", () => {
    expect(() => loadConfig({} as NodeJS.ProcessEnv)).toThrow(/DATABASE_URL/);
  });

  it("requires a real cookie secret in production", () => {
    expect(() => loadConfig({ ...base, NODE_ENV: "production" } as NodeJS.ProcessEnv)).toThrow(
      /COOKIE_SECRET/,
    );
  });

  it("falls back pgboss url to the database url", () => {
    const c = loadConfig(base as NodeJS.ProcessEnv);
    expect(c.pgbossDatabaseUrl).toBe(base.DATABASE_URL);
  });
});
