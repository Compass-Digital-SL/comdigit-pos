import { describe, expect, it } from "vitest";
import { MIGRATIONS_DIR } from "../migrate.js";
import { lintMigrationsDir, lintSql } from "./expand-contract.js";

describe("expand/contract migration lint", () => {
  it("passes a pure expand migration (CREATE only)", () => {
    expect(lintSql("0001_init.sql", "CREATE TABLE foo (id uuid);")).toEqual([]);
  });

  it("flags DROP COLUMN in an expand migration (the destructive fixture)", () => {
    const v = lintSql("0002_oops.sql", "ALTER TABLE example_items DROP COLUMN note;");
    expect(v).toHaveLength(1);
    expect(v[0]?.op).toBe("DROP COLUMN");
  });

  it("flags DROP TABLE and RENAME in an expand migration", () => {
    expect(lintSql("x.sql", "DROP TABLE foo;")[0]?.op).toBe("DROP TABLE");
    expect(lintSql("x.sql", "ALTER TABLE foo RENAME COLUMN a TO b;")[0]?.op).toBe("RENAME COLUMN");
    expect(lintSql("x.sql", "ALTER TABLE foo RENAME TO bar;")[0]?.op).toBe("RENAME TABLE");
  });

  it("allows a destructive change in a *.contract.sql file carrying the marker", () => {
    const sql =
      "--@contract-ok: column retired in v0.2, no N-1 client reads it\nALTER TABLE example_items DROP COLUMN note;";
    expect(lintSql("0009_drop_note.contract.sql", sql)).toEqual([]);
  });

  it("flags a contract migration missing the marker", () => {
    const v = lintSql("0009_drop_note.contract.sql", "ALTER TABLE example_items DROP COLUMN note;");
    expect(v).toHaveLength(1);
    expect(v[0]?.reason).toMatch(/--@contract-ok/);
  });

  it("the shipped migrations directory is clean", () => {
    expect(lintMigrationsDir(MIGRATIONS_DIR)).toEqual([]);
  });
});
