import { SYSTEM_ROLES, type SystemRoleKey, systemRolePermissionKeys } from "@comdigit/modules";
import type { Sql } from "../client.js";

/**
 * Access-control seeding (T09): install a tenant's system roles and their
 * permission rows, and assign roles to users. The role catalogue and the
 * permission keys are the single source of truth in `@comdigit/modules`; this
 * seeder materialises them into the tenant's `roles` / `role_permissions` rows
 * so the API can resolve a user's effective permissions in one indexed query.
 *
 * The `tx`-taking helpers run inside a caller's transaction that has already set
 * `app.tenant_id` (used by `seedDemoTenant`); the standalone `seedAccessRoles` /
 * `assignRole` open their own tenant-scoped transaction for direct use.
 */

/** Insert the seven system roles + their permissions into the open tx. Returns ids by key. */
export async function insertSystemRoles(
  tx: Sql,
  tenantId: string,
): Promise<Record<string, string>> {
  const roleIdsByKey: Record<string, string> = {};
  for (const role of SYSTEM_ROLES) {
    const rows = (await tx`
      INSERT INTO roles (
        tenant_id, key, name, description, is_system, max_line_ppm, max_order_ppm
      )
      VALUES (
        ${tenantId}, ${role.key}, ${role.name}, ${role.description}, true,
        ${role.discountLimits.maxLinePpm}, ${role.discountLimits.maxOrderPpm}
      )
      RETURNING id
    `) as unknown as { id: string }[];
    const roleId = rows[0]?.id as string;
    roleIdsByKey[role.key] = roleId;

    for (const permission of systemRolePermissionKeys(role.key)) {
      await tx`
        INSERT INTO role_permissions (tenant_id, role_id, permission)
        VALUES (${tenantId}, ${roleId}, ${permission})
      `;
    }
  }
  return roleIdsByKey;
}

/** Assign a role (by id) to a user, optionally scoped to one location, in the open tx. */
export async function insertRoleAssignment(
  tx: Sql,
  tenantId: string,
  input: { userId: string; roleId: string; locationId?: string | null },
): Promise<void> {
  await tx`
    INSERT INTO role_assignments (tenant_id, user_id, role_id, location_id)
    VALUES (${tenantId}, ${input.userId}, ${input.roleId}, ${input.locationId ?? null})
    ON CONFLICT DO NOTHING
  `;
}

/** Standalone: open a tenant-scoped tx and seed the system roles. Returns ids by key. */
export async function seedAccessRoles(sql: Sql, tenantId: string): Promise<Record<string, string>> {
  return sql.begin(async (tx) => {
    await tx`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    return insertSystemRoles(tx as unknown as Sql, tenantId);
  }) as Promise<Record<string, string>>;
}

/** Standalone: assign a system role (by key) to a user, optionally location-scoped. */
export async function assignRole(
  sql: Sql,
  tenantId: string,
  input: { userId: string; roleKey: SystemRoleKey; locationId?: string | null },
): Promise<void> {
  await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    const rows = (await tx`
      SELECT id FROM roles WHERE key = ${input.roleKey} LIMIT 1
    `) as unknown as { id: string }[];
    const roleId = rows[0]?.id;
    if (!roleId) throw new Error(`role ${input.roleKey} not seeded for tenant ${tenantId}`);
    await insertRoleAssignment(tx as unknown as Sql, tenantId, {
      userId: input.userId,
      roleId,
      locationId: input.locationId ?? null,
    });
  });
}
