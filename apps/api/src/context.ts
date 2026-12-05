import { fromNodeHeaders } from "better-auth/node";
import type { FastifyRequest } from "fastify";
import type { AppConfig } from "./config.js";
import { ForbiddenError, UnauthorizedError } from "./errors.js";
import type { Auth } from "./modules/identity/auth.js";

/**
 * Request identity resolution.
 *
 * **T07.** The authenticated staff user now comes from the Better Auth session
 * cookie: `resolveIdentity` calls `auth.api.getSession` and, when a valid,
 * non-expired session is present, uses its user id. Better Auth's `expiresIn`
 * is an idle (sliding) window, so the **absolute** session cap from config is
 * enforced here (a session older than the cap is treated as unauthenticated).
 *
 * The **active tenant** still comes from the `x-tenant-id` header: a user is
 * authenticated before any organisation is selected, and user→tenant membership
 * is the tenant-scoped layer that arrives in T08. Until then, when no session
 * cookie is present the stub `x-user-id` header is still honoured, so routes
 * and RLS remain testable exactly as in T05.
 */
export interface RequestIdentity {
  tenantId: string;
  userId: string | undefined;
  locationId: string | undefined;
}

function header(request: FastifyRequest, name: string): string | undefined {
  const value = request.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

/**
 * The authenticated user id from the Better Auth session, or `undefined` when
 * there is no session or it has exceeded the absolute timeout.
 */
export async function sessionUserId(
  request: FastifyRequest,
  auth: Auth,
  config: AppConfig,
): Promise<string | undefined> {
  const result = await auth.api.getSession({ headers: fromNodeHeaders(request.headers) });
  if (!result) return undefined;
  const createdAt = new Date(result.session.createdAt).getTime();
  const ageMs = Date.now() - createdAt;
  if (ageMs > config.auth.sessionAbsoluteTimeoutSeconds * 1000) {
    // Absolute cap reached: refuse even though the idle window may be alive.
    return undefined;
  }
  return result.user.id;
}

/**
 * Resolve the active tenant for the request (T08).
 *
 * - **Single-tenant instance** (a Compass cell / self-owned server): the tenant
 *   is fixed by instance config (`TENANT_ID`). A request header that names a
 *   different tenant is refused — this instance serves exactly one business.
 * - **Shared DB** (`MULTI_TENANT`: demo/training/staging, a franchise owner —
 *   ADR-0005): the tenant comes from the request (`x-tenant-id`; hostname
 *   mapping is a later refinement). Membership then authorises the user for it.
 * - With no configured tenant (local/dev), the header is the source, as before.
 */
export function resolveTenantId(request: FastifyRequest, config: AppConfig): string {
  const headerTenant = header(request, "x-tenant-id");
  if (!config.tenant.multiTenant && config.tenant.tenantId) {
    if (headerTenant && headerTenant !== config.tenant.tenantId) {
      throw new ForbiddenError("This instance serves a single tenant.");
    }
    return config.tenant.tenantId;
  }
  if (!headerTenant) {
    throw new UnauthorizedError("Missing tenant context (x-tenant-id).");
  }
  return headerTenant;
}

export async function resolveIdentity(
  request: FastifyRequest,
  auth: Auth,
  config: AppConfig,
): Promise<RequestIdentity> {
  const authenticatedUserId = await sessionUserId(request, auth, config);

  const tenantId = resolveTenantId(request, config);

  return {
    tenantId,
    userId: authenticatedUserId ?? header(request, "x-user-id"),
    locationId: header(request, "x-location-id"),
  };
}
