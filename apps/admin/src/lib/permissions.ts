import { PERMISSIONS, type Permission } from "@comdigit/modules";

/**
 * The assignable-permission catalogue, grouped by module, for the custom-role
 * permission picker (T12). The catalogue is the single source of truth
 * (packages/modules) — only `assignable` permissions may be put on a role, and
 * the API re-checks this plus the privilege-escalation rule, so the picker is a
 * convenience, not the enforcement point. Labels here are the catalogue's
 * English labels; a later task localises them.
 */
export interface PermissionGroup {
  module: string;
  permissions: Permission[];
}

export const ASSIGNABLE_PERMISSION_GROUPS: readonly PermissionGroup[] = buildGroups();

function buildGroups(): PermissionGroup[] {
  const byModule = new Map<string, Permission[]>();
  for (const permission of PERMISSIONS) {
    if (!permission.assignable) continue;
    const list = byModule.get(permission.module) ?? [];
    list.push(permission);
    byModule.set(permission.module, list);
  }
  return [...byModule.entries()]
    .map(([module, permissions]) => ({
      module,
      permissions: permissions.sort((a, b) => a.key.localeCompare(b.key)),
    }))
    .sort((a, b) => a.module.localeCompare(b.module));
}
