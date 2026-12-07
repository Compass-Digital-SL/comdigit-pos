import type { SystemRoleKey } from "@comdigit/modules";
import type { Sql } from "../client.js";
import { insertRoleAssignment, insertSystemRoles } from "./access.js";

/**
 * Demo/organisation seeding (T08): populate a tenant with its self-tenancy row,
 * locations, terminals and (optionally) staff memberships. It sets
 * `app.tenant_id` inside its transaction, so every insert runs under the same
 * RLS the application does — a seed cannot write across tenants. Run it once per
 * tenant; a shared demo database is seeded by calling it for each tenant, which
 * is the multi-tenant-DB path (ADR-0005) exercised by the tenancy tests.
 *
 * `sql` must be an `app_<slug>` or `migrator_<slug>` connection; a referenced
 * user must already exist in the Better Auth "user" table (0004).
 */

export type TerminalKind = "desktop" | "phone" | "pwa";
export type EnrolmentStatus = "pending" | "active" | "revoked";

export interface DemoLocationSpec {
  code: string;
  name: string;
  receiptPrefix: string;
}

export interface DemoTerminalSpec {
  locationCode: string;
  kind: TerminalKind;
  code: string;
  name: string;
  status?: EnrolmentStatus;
}

export interface DemoMemberSpec {
  userId: string;
  status?: EnrolmentStatus;
  defaultLocationCode?: string;
  /** System roles to grant (default: ["owner"]). */
  roleKeys?: SystemRoleKey[];
  /**
   * Scope the member's role assignments to this location only (by code). When
   * omitted the roles are granted for all locations.
   */
  roleLocationCode?: string;
}

export interface DemoTenantSpec {
  tenantId: string;
  name: string;
  legalName?: string;
  locations?: DemoLocationSpec[];
  terminals?: DemoTerminalSpec[];
  members?: DemoMemberSpec[];
}

export interface DemoTenantResult {
  tenantId: string;
  locationIdsByCode: Record<string, string>;
  terminalIdsByCode: Record<string, string>;
}

/** The default demo shape: two locations, three terminals (acceptance T08). */
const DEFAULT_LOCATIONS: DemoLocationSpec[] = [
  { code: "MAIN", name: "Main Store", receiptPrefix: "MN" },
  { code: "BR01", name: "Branch 1", receiptPrefix: "B1" },
];
const DEFAULT_TERMINALS: DemoTerminalSpec[] = [
  {
    locationCode: "MAIN",
    kind: "desktop",
    code: "MAIN-01",
    name: "Main counter 1",
    status: "active",
  },
  { locationCode: "MAIN", kind: "pwa", code: "MAIN-02", name: "Main tablet", status: "active" },
  { locationCode: "BR01", kind: "phone", code: "BR01-01", name: "Branch phone", status: "pending" },
];

/** Seed one tenant's organisation data. Returns the created ids by code. */
export async function seedDemoTenant(sql: Sql, spec: DemoTenantSpec): Promise<DemoTenantResult> {
  const locations = spec.locations ?? DEFAULT_LOCATIONS;
  const terminals = spec.terminals ?? DEFAULT_TERMINALS;
  const members = spec.members ?? [];

  return sql.begin(async (tx) => {
    await tx`SELECT set_config('app.tenant_id', ${spec.tenantId}, true)`;

    // The tenant's own row: id = tenant_id (self-tenancy).
    await tx`
      INSERT INTO tenants (id, tenant_id, name, legal_name)
      VALUES (${spec.tenantId}, ${spec.tenantId}, ${spec.name}, ${spec.legalName ?? null})
    `;

    const locationIdsByCode: Record<string, string> = {};
    for (const l of locations) {
      const rows = (await tx`
        INSERT INTO locations (tenant_id, code, name, receipt_prefix)
        VALUES (${spec.tenantId}, ${l.code}, ${l.name}, ${l.receiptPrefix})
        RETURNING id
      `) as unknown as { id: string }[];
      locationIdsByCode[l.code] = rows[0]?.id as string;
    }

    const terminalIdsByCode: Record<string, string> = {};
    for (const t of terminals) {
      const locationId = locationIdsByCode[t.locationCode];
      if (!locationId) {
        throw new Error(`terminal ${t.code} references unknown location ${t.locationCode}`);
      }
      const rows = (await tx`
        INSERT INTO terminals (tenant_id, location_id, kind, code, name, status)
        VALUES (
          ${spec.tenantId}, ${locationId}, ${t.kind}, ${t.code}, ${t.name}, ${t.status ?? "pending"}
        )
        RETURNING id
      `) as unknown as { id: string }[];
      terminalIdsByCode[t.code] = rows[0]?.id as string;
    }

    // Seed the tenant's system roles (T09) so memberships can be given a role.
    const roleIdsByKey = await insertSystemRoles(tx as unknown as Sql, spec.tenantId);

    for (const m of members) {
      const defaultLocationId = m.defaultLocationCode
        ? (locationIdsByCode[m.defaultLocationCode] ?? null)
        : null;
      await tx`
        INSERT INTO memberships (tenant_id, user_id, default_location_id, status)
        VALUES (${spec.tenantId}, ${m.userId}, ${defaultLocationId}, ${m.status ?? "active"})
      `;

      const roleKeys = m.roleKeys ?? ["owner"];
      const roleLocationId = m.roleLocationCode
        ? (locationIdsByCode[m.roleLocationCode] ?? null)
        : null;
      for (const roleKey of roleKeys) {
        const roleId = roleIdsByKey[roleKey];
        if (!roleId) throw new Error(`member ${m.userId} references unknown role ${roleKey}`);
        await insertRoleAssignment(tx as unknown as Sql, spec.tenantId, {
          userId: m.userId,
          roleId,
          locationId: roleLocationId,
        });
      }
    }

    return { tenantId: spec.tenantId, locationIdsByCode, terminalIdsByCode };
  }) as Promise<DemoTenantResult>;
}
