import { isSelfServicePermission } from "@comdigit/modules";
import type { TenantAccess } from "../db.js";
import { ForbiddenError } from "../errors.js";

/**
 * Permission guard (T09 — replaces the T05 stub).
 *
 * Deny by default: an authenticated member may only call a route whose
 * `permission` is in their effective set for the request's location, resolved
 * once per request by {@link TenantDatabase.resolveAccess} and cached on the
 * request (so the check itself is an O(1) `Set.has`, ≤ 1 ms p95). Bypasses:
 *  - a self-service permission (reading one's own identity/permissions, asking
 *    for an override token) is allowed for any authenticated member;
 *  - the `identity` module is pre-organisation (a user is authenticated before
 *    selecting a tenant), so it is not permission-gated here;
 *  - a Compass platform admin holds every permission implicitly.
 *
 * When no user is resolved (the legacy header stub used by T05 tests, and any
 * unauthenticated request) the guard does not enforce — exactly as the
 * membership gate is skipped — so those paths behave as before. The
 * `x-deny-permissions` header is retained as a testing seam: it forces a 403 for
 * the listed permissions regardless of the resolved set.
 */

export interface GuardInput {
  module: string;
  permission: string;
  /** Resolved access for the request, or undefined when no user is authenticated. */
  access: TenantAccess | undefined;
  /** Permissions to force-deny (the `x-deny-permissions` testing seam). */
  deny: readonly string[];
}

export function enforcePermission(input: GuardInput): void {
  const { module, permission, access, deny } = input;

  if (deny.includes(permission)) {
    throw new ForbiddenError(`Permission '${permission}' denied (x-deny-permissions).`);
  }

  // No authenticated user → do not enforce (unauthenticated / legacy stub path).
  if (!access) return;

  // Self-service routes and the pre-organisation identity module are open to any
  // authenticated member (the membership gate still applies to non-identity).
  if (isSelfServicePermission(permission)) return;
  if (module === "identity") return;

  // Compass platform staff hold every permission.
  if (access.isPlatformAdmin) return;

  if (!access.permissions.has(permission)) {
    throw new ForbiddenError(`You do not have the '${permission}' permission.`);
  }
}
