import { describe, expect, it } from "vitest";
import { appRole, assertSlug, dbName, migratorRole, quoteIdent, readonlyRole } from "./names.js";

describe("names / slug validation", () => {
  it("accepts well-formed slugs", () => {
    for (const s of ["acme", "shop_01", "a1", "lanka_lifestyle_99"]) {
      expect(() => assertSlug(s)).not.toThrow();
    }
  });

  it("rejects slugs that could break out of an identifier", () => {
    for (const s of ["", "A", "1abc", "ab-cd", "ab cd", 'x";DROP', "ab.cd", "x".repeat(40)]) {
      expect(() => assertSlug(s)).toThrow();
    }
  });

  it("builds the per-customer identifiers", () => {
    expect(dbName("acme")).toBe("db_acme");
    expect(migratorRole("acme")).toBe("migrator_acme");
    expect(appRole("acme")).toBe("app_acme");
    expect(readonlyRole("acme")).toBe("readonly_acme");
  });

  it("double-quotes identifiers", () => {
    expect(quoteIdent("db_acme")).toBe('"db_acme"');
  });
});
