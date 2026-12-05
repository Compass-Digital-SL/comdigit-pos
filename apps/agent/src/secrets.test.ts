import { describe, expect, it } from "vitest";
import {
  assertSlug,
  generateCustomerSecrets,
  renderCustomerEnv,
  roleNames,
  SLUG_RE,
} from "./secrets.js";

describe("assertSlug / SLUG_RE", () => {
  it("accepts valid slugs", () => {
    for (const s of ["acme", "acme-stores", "shop123", "a1b"]) {
      expect(SLUG_RE.test(s)).toBe(true);
      expect(() => assertSlug(s)).not.toThrow();
    }
  });

  it("rejects invalid slugs", () => {
    for (const s of ["Acme", "ab", "-acme", "acme-", "a_b", "x".repeat(60)]) {
      expect(() => assertSlug(s)).toThrow();
    }
  });
});

describe("roleNames", () => {
  it("derives DB and role names from the slug", () => {
    expect(roleNames("acme")).toEqual({
      database: "db_acme",
      app: "app_acme",
      migrator: "migrator_acme",
      readonly: "readonly_acme",
    });
  });
});

describe("generateCustomerSecrets", () => {
  it("produces non-empty, independent secrets each call", () => {
    const a = generateCustomerSecrets();
    const b = generateCustomerSecrets();
    for (const v of Object.values(a)) expect(v.length).toBeGreaterThan(20);
    // No value should collide between two independent generations.
    expect(new Set([...Object.values(a), ...Object.values(b)]).size).toBe(10);
  });

  it("produces URL-safe tokens (base64url: no +, /, or =)", () => {
    const s = generateCustomerSecrets();
    for (const v of Object.values(s)) expect(v).toMatch(/^[A-Za-z0-9_-]+$/);
  });
});

describe("renderCustomerEnv", () => {
  it("builds an app-role connection string and secret env", () => {
    const secrets = generateCustomerSecrets();
    const env = renderCustomerEnv({ slug: "acme", secrets, pgHost: "pg", pgPort: 5432 });
    expect(env).toContain(
      `DATABASE_URL=postgres://app_acme:${secrets.appDbPassword}@pg:5432/db_acme`,
    );
    expect(env).toContain(`COOKIE_SECRET=${secrets.sessionSecret}`);
    expect(env).toContain(`CSRF_SECRET=${secrets.csrfSecret}`);
    // Never leaks the migrator/readonly passwords into the app env file.
    expect(env).not.toContain(secrets.migratorDbPassword);
  });
});
