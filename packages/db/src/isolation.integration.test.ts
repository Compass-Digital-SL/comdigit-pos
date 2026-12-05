import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "./client.js";
import { tenantTableRegistry } from "./schema/_helpers.js";
import {
  assertForceRls,
  collectTenantTables,
  provisionTestCustomer,
  runCrudIsolation,
  type TestCustomer,
} from "./testing/index.js";

/**
 * The generated isolation suite — the heart of T04. It introspects the migrated
 * database and proves tenant isolation for every table built with the helper,
 * plus the DB-role guarantees (no BYPASSRLS, no DDL, append-only).
 */
describe("generated isolation suite", () => {
  let customer: TestCustomer;
  let appSql: Sql;
  let migSql: Sql;
  const tenantA = uuidv7();
  const tenantB = uuidv7();

  beforeAll(async () => {
    customer = await provisionTestCustomer({ slug: `iso_${Date.now().toString(36)}` });
    appSql = customer.app();
    migSql = customer.migrator();
  }, 60_000);

  afterAll(async () => {
    await customer?.cleanup();
  });

  it("migrated at least the two sample tables", async () => {
    const names = (await collectTenantTables(migSql, customer.creds.roles.app.role)).map(
      (t) => t.name,
    );
    expect(names).toContain("example_items");
    expect(names).toContain("example_ledger");
  });

  it("every tenant table has FORCE RLS and a policy", async () => {
    const tables = await collectTenantTables(migSql, customer.creds.roles.app.role);
    expect(() => assertForceRls(tables)).not.toThrow();
  });

  it("cross-tenant select/update/delete affect 0 rows, and cross-tenant insert is rejected", async () => {
    for (const meta of tenantTableRegistry) {
      const report = await runCrudIsolation(appSql, meta.name, tenantA, tenantB, meta.appendOnly);
      expect(report.insertedForA, `${meta.name}: A should insert`).toBe(true);
      expect(report.bSeesA, `${meta.name}: B must not see A's row`).toBe(0);
      if (!meta.appendOnly) {
        expect(report.bUpdatedA, `${meta.name}: B must not update A's row`).toBe(0);
        expect(report.bDeletedA, `${meta.name}: B must not delete A's row`).toBe(0);
      }
      expect(report.crossTenantInsertRejected, `${meta.name}: cross-tenant insert must fail`).toBe(
        true,
      );
    }
  });

  it("the app role has no UPDATE/DELETE on append-only tables, full DML on the rest", async () => {
    const info = await collectTenantTables(migSql, customer.creds.roles.app.role);
    for (const meta of tenantTableRegistry) {
      const t = info.find((x) => x.name === meta.name);
      expect(t, `${meta.name} present`).toBeDefined();
      if (meta.appendOnly) {
        expect(t?.appCanUpdate, `${meta.name}: no UPDATE`).toBe(false);
        expect(t?.appCanDelete, `${meta.name}: no DELETE`).toBe(false);
      } else {
        expect(t?.appCanUpdate, `${meta.name}: UPDATE allowed`).toBe(true);
        expect(t?.appCanDelete, `${meta.name}: DELETE allowed`).toBe(true);
      }
    }
  });

  it("a tenant table shipped WITHOUT the helper (no FORCE RLS) fails the suite", async () => {
    await migSql.unsafe(`CREATE TABLE bad_raw (
      id uuid PRIMARY KEY DEFAULT uuidv7(), tenant_id uuid NOT NULL, label text
    )`);
    try {
      const tables = await collectTenantTables(migSql, customer.creds.roles.app.role);
      expect(tables.some((t) => t.name === "bad_raw")).toBe(true);
      expect(() => assertForceRls(tables)).toThrow(/bad_raw/);
    } finally {
      await migSql.unsafe("DROP TABLE bad_raw");
    }
  });

  it("the app role has no BYPASSRLS and no DDL rights", async () => {
    const roles = await migSql<
      { rolbypassrls: boolean; rolsuper: boolean; rolcreatedb: boolean }[]
    >`
      SELECT rolbypassrls, rolsuper, rolcreatedb FROM pg_roles WHERE rolname = ${customer.creds.roles.app.role}
    `;
    const role = roles[0];
    expect(role).toBeDefined();
    expect(role?.rolbypassrls).toBe(false);
    expect(role?.rolsuper).toBe(false);
    expect(role?.rolcreatedb).toBe(false);

    await expect(appSql.unsafe("CREATE TABLE app_cannot_ddl (x int)")).rejects.toThrow();
  });

  it("row_version increases monotonically across insert and update (per DB)", async () => {
    const versions = await (async () => {
      const first = await appSql.begin(async (tx) => {
        await tx`SELECT set_config('app.tenant_id', ${tenantA}, true)`;
        const r1 =
          await tx`INSERT INTO example_items (tenant_id, name) VALUES (${tenantA}, 'rv-1') RETURNING id, row_version`;
        const r2 =
          await tx`INSERT INTO example_items (tenant_id, name) VALUES (${tenantA}, 'rv-2') RETURNING id, row_version`;
        const row1 = r1[0];
        const row2 = r2[0];
        if (!row1 || !row2) throw new Error("expected inserted rows");
        const upd =
          await tx`UPDATE example_items SET note = 'touched' WHERE id = ${row1.id} RETURNING row_version, updated_at`;
        const updRow = upd[0];
        if (!updRow) throw new Error("expected updated row");
        return {
          v1: BigInt(row1.row_version),
          v2: BigInt(row2.row_version),
          vUpd: BigInt(updRow.row_version),
        };
      });
      return first;
    })();

    expect(versions.v2).toBeGreaterThan(versions.v1);
    expect(versions.vUpd).toBeGreaterThan(versions.v2);
  });
});
