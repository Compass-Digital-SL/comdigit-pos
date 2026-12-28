import type { RoleGrant } from "@comdigit/contracts";

/**
 * What the Edit roles dialog has ticked: for each role, the locations it applies
 * at (`null` = every location). An empty set is a role with no location chosen
 * yet, which cannot be saved: it must never turn into "every location".
 */
export type RoleSelection = ReadonlyMap<string, ReadonlySet<string | null>>;

export function toRoleSelection(grants: readonly RoleGrant[]): RoleSelection {
  const selection = new Map<string, Set<string | null>>();
  for (const { roleId, locationId } of grants) {
    selection.set(roleId, (selection.get(roleId) ?? new Set()).add(locationId));
  }
  return selection;
}

/** The grants to save, or `null` while a ticked role has no location chosen. */
export function toRoleGrants(selection: RoleSelection): RoleGrant[] | null {
  const entries = [...selection];
  if (entries.some(([, where]) => where.size === 0)) return null;
  return entries.flatMap(([roleId, where]) =>
    [...where].map((locationId) => ({ roleId, locationId })),
  );
}

/** Tick or untick a role; a newly ticked one starts with no location chosen. */
export function toggleRole(selection: RoleSelection, roleId: string, on: boolean): RoleSelection {
  const next = new Map(selection);
  if (on) next.set(roleId, new Set());
  else next.delete(roleId);
  return next;
}

/** Tick or untick one location (`null` = every location, which replaces the rest). */
export function toggleRoleLocation(
  selection: RoleSelection,
  roleId: string,
  locationId: string | null,
  on: boolean,
): RoleSelection {
  const where = new Set(locationId === null ? [] : selection.get(roleId));
  if (on) where.add(locationId);
  else where.delete(locationId);
  return new Map(selection).set(roleId, where);
}
