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

  it("defaults the auth config (2FA off, breached-password on, 30-min-safe sessions)", () => {
    const c = loadConfig(base as NodeJS.ProcessEnv);
    expect(c.auth.require2fa).toBe(false);
    expect(c.auth.breachedPasswordCheck).toBe(true);
    expect(c.auth.basePath).toBe("/api/auth");
    expect(c.auth.minPasswordLength).toBe(10);
    expect(c.auth.trustedOrigins).toContain(c.auth.baseURL);
    expect(c.auth.sessionAbsoluteTimeoutSeconds).toBeGreaterThanOrEqual(
      c.auth.sessionIdleTimeoutSeconds,
    );
  });

  it("parses auth flags and defaults email to smtp (Mailpit)", () => {
    const c = loadConfig({
      ...base,
      AUTH_REQUIRE_2FA: "true",
      AUTH_BREACHED_PASSWORD_CHECK: "0",
    } as NodeJS.ProcessEnv);
    expect(c.auth.require2fa).toBe(true);
    expect(c.auth.breachedPasswordCheck).toBe(false);
    expect(c.email.provider).toBe("smtp");
    expect(c.email.smtpPort).toBe(1025);
  });

  it("requires a real auth secret in production", () => {
    expect(() =>
      loadConfig({
        ...base,
        NODE_ENV: "production",
        COOKIE_SECRET: "a-real-cookie-secret-value",
      } as NodeJS.ProcessEnv),
    ).toThrow(/AUTH_SECRET/);
  });

  it("rejects an absolute session timeout below the idle timeout", () => {
    expect(() =>
      loadConfig({
        ...base,
        SESSION_IDLE_TIMEOUT: "3600",
        SESSION_ABSOLUTE_TIMEOUT: "60",
      } as NodeJS.ProcessEnv),
    ).toThrow(/SESSION_ABSOLUTE_TIMEOUT/);
  });
});
