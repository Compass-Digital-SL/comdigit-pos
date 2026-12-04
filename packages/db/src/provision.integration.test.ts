import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { openSql } from "./client.js";
import { adminConnection, roleUrl } from "./env.js";
import { migrate } from "./migrate.js";
import {
  type CustomerCredentials,
  createCustomerDatabase,
  dropCustomerDatabase,
} from "./provision.js";
import { exampleItemsSeeder } from "./seed/example.js";
import { runSeeders } from "./seed/index.js";

/**
 * Provisioning, cross-database isolation and the seed framework against real
 * Postgres 18. Two customers are provisioned so we can prove `app_a` cannot even
 * connect to `db_b`.
 */
describe("per-customer provisioning", () => {
  const admin = adminConnection();
  const slugA = `prov_a_${Date.now().toString(36)}`;
  const slugB = `prov_b_${Date.now().toString(36)}`;
  let a: CustomerCredentials;
  let b: CustomerCredentials;

  beforeAll(async () => {
    a = await createCustomerDatabase(slugA, { admin, dropFirst: true });
    b = await createCustomerDatabase(slugB, { admin, dropFirst: true });
    await migrate(a.roles.migrator.url, slugA);
    await migrate(b.roles.migrator.url, slugB);
  }, 60_000);

  afterAll(async () => {
    await dropCustomerDatabase(slugA, { admin });
    await dropCustomerDatabase(slugB, { admin });
  });

  it("creates the three roles and the owned database", async () => {
    expect(a.database).toBe(`db_${slugA}`);
    expect(a.roles.app.role).toBe(`app_${slugA}`);
    expect(a.roles.migrator.role).toBe(`migrator_${slugA}`);
    expect(a.roles.readonly.role).toBe(`readonly_${slugA}`);
  });

  it("app_a CANNOT connect to db_b (CONNECT revoked from PUBLIC)", async () => {
    const crossUrl = roleUrl(admin, a.roles.app.role, a.roles.app.password, b.database);
    const sql = openSql(crossUrl);
    try {
      await expect(sql`SELECT 1`).rejects.toThrow();
    } finally {
      await sql.end();
    }
  });

  it("app_a CAN connect to its own db_a", async () => {
    const sql = openSql(a.roles.app.url);
    try {
      const r = await sql<{ ok: number }[]>`SELECT 1 AS ok`;
      expect(r[0]?.ok).toBe(1);
    } finally {
      await sql.end();
    }
  });

  it("the readonly role cannot write", async () => {
    const sql = openSql(a.roles.readonly.url);
    const tenant = uuidv7();
    try {
      await sql`SELECT set_config('app.tenant_id', ${tenant}, false)`;
      await expect(
        sql`INSERT INTO example_items (tenant_id, name) VALUES (${tenant}, 'nope')`,
      ).rejects.toThrow();
    } finally {
      await sql.end();
    }
  });

  it("runs seeders inside the tenant scope", async () => {
    const sql = openSql(a.roles.app.url);
    const tenant = uuidv7();
    try {
      const result = await runSeeders(sql, tenant, [exampleItemsSeeder]);
      expect(result.ran).toEqual(["example-items"]);
      const rows = await sql.begin(async (tx) => {
        await tx`SELECT set_config('app.tenant_id', ${tenant}, true)`;
        return tx`SELECT count(*)::int AS n FROM example_items`;
      });
      expect(rows[0]?.n).toBe(2);
    } finally {
      await sql.end();
    }
  });
});
