import { SYSTEM_ROLES, systemRolePermissionKeys } from "@comdigit/modules";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { migrate } from "./migrate.js";
import { seedAccessRoles } from "./seed/access.js";
import { asTenant, provisionTestCustomer, type TestCustomer } from "./testing/index.js";

const SHIFT_KEYS = ["shift.open", "shift.read"];

/** 0018: tenants seeded before T25 get the shift permissions their roles now carry. */
describe("0018_shift_grants", () => {
  let customer: TestCustomer;
  const tenants = [uuidv7(), uuidv7()];

  beforeAll(async () => {
    customer = await provisionTestCustomer();
    const app = customer.app();
    for (const tenantId of tenants) {
      await seedAccessRoles(app, tenantId);
      // Back to the pre-T25 state, plus a custom role the migration must not touch.
      await asTenant(app, tenantId, async (tx) => {
        await tx`delete from role_permissions where permission in ${tx(SHIFT_KEYS)}`;
        await tx`insert into roles (tenant_id, key, name, is_system)
          values (${tenantId}, 'custom', 'Custom', false)`;
      });
    }
    await customer.migrator()`delete from _db_migrations where id = '0018_shift_grants.sql'`;
  }, 60_000);

  afterAll(async () => {
    await customer?.cleanup();
  });

  it("grants exactly what the role catalogue gives a new tenant, and keeps RLS forced", async () => {
    const { creds } = customer;
    const result = await migrate(creds.roles.migrator.url, creds.slug);
    expect(result.applied).toEqual(["0018_shift_grants.sql"]);

    const expected = SYSTEM_ROLES.flatMap((role) =>
      systemRolePermissionKeys(role.key)
        .filter((key) => SHIFT_KEYS.includes(key))
        .map((key) => `${role.key}:${key}`),
    ).sort();
    for (const tenantId of tenants) {
      const granted = (await asTenant(
        customer.app(),
        tenantId,
        (tx) => tx`select r.key || ':' || p.permission as g
          from role_permissions p join roles r on r.id = p.role_id
          where p.permission in ${tx(SHIFT_KEYS)}`,
      )) as unknown as { g: string }[];
      expect(granted.map((row) => row.g).sort()).toEqual(expected);
    }
    const forced = await customer.migrator()`select relname from pg_class
      where relname in ('roles', 'role_permissions') and relforcerowsecurity`;
    expect(forced).toHaveLength(2);
  }, 60_000);
});
