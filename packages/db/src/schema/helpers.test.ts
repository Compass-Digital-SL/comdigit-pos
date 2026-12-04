import { getTableName } from "drizzle-orm";
import { text } from "drizzle-orm/pg-core";
import { afterEach, describe, expect, it } from "vitest";
import { _resetTenantTableRegistry, tenantTable, tenantTableRegistry } from "./_helpers.js";
import { tenantTableStatements } from "./rls.js";

describe("tenantTable helper", () => {
  afterEach(() => _resetTenantTableRegistry());

  it("registers the table and its append-only flag", () => {
    tenantTable("widgets", { label: text("label") });
    tenantTable("stock_moves", { qty: text("qty") }, { appendOnly: true });

    expect(tenantTableRegistry).toHaveLength(2);
    expect(tenantTableRegistry.find((t) => t.name === "widgets")?.appendOnly).toBe(false);
    expect(tenantTableRegistry.find((t) => t.name === "stock_moves")?.appendOnly).toBe(true);
  });

  it("adds the standard columns and keeps the given name", () => {
    const t = tenantTable("things", { label: text("label") });
    expect(getTableName(t)).toBe("things");
    for (const col of ["id", "tenant_id", "created_at", "updated_at", "row_version"]) {
      expect(Object.values(t).some((c) => (c as { name?: string }).name === col)).toBe(true);
    }
  });
});

describe("rls statement generation", () => {
  it("grants INSERT+SELECT only (no UPDATE/DELETE) to the app role for append-only tables", () => {
    const stmts = tenantTableStatements({ name: "audit_log", appendOnly: true }, "acme").join("\n");
    expect(stmts).toContain('GRANT SELECT, INSERT ON "audit_log" TO "app_acme"');
    expect(stmts).not.toContain('UPDATE, DELETE ON "audit_log" TO "app_acme"');
    expect(stmts).toContain("FORCE ROW LEVEL SECURITY");
    expect(stmts).toContain("NULLIF(current_setting('app.tenant_id', true), '')::uuid");
  });

  it("grants full DML to the app role for ordinary tenant tables", () => {
    const stmts = tenantTableStatements({ name: "widgets", appendOnly: false }, "acme").join("\n");
    expect(stmts).toContain('GRANT SELECT, INSERT, UPDATE, DELETE ON "widgets" TO "app_acme"');
  });
});
