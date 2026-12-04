import type { RequestIdentity } from "../context.js";
import { ForbiddenError } from "../errors.js";

/**
 * Permission guard.
 *
 * **Stub (T05).** Real RBAC — role memberships, location scoping, manager
 * override tokens — is T09, which replaces this module. The skeleton keeps the
 * guard as a single chokepoint every route passes through so the wiring (route
 * declares `permission` → guard is called before the handler) exists and is
 * tested now.
 *
 * Default behaviour: allow. For tests and local exploration, a request may send
 * `x-deny-permissions: perm.a,perm.b` to make the guard deny those permissions
 * with a 403, exercising the deny path without real roles.
 */
export type PermissionGuard = (
  identity: RequestIdentity,
  permission: string,
  deny: string[],
) => void;

export const stubPermissionGuard: PermissionGuard = (_identity, permission, deny) => {
  if (deny.includes(permission)) {
    throw new ForbiddenError(`Permission '${permission}' denied (stub guard; real RBAC in T09).`);
  }
};
