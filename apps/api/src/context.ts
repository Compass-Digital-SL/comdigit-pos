import { fromNodeHeaders } from "better-auth/node";
import type { FastifyRequest } from "fastify";
import type { AppConfig } from "./config.js";
import { UnauthorizedError } from "./errors.js";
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

export async function resolveIdentity(
  request: FastifyRequest,
  auth: Auth,
  config: AppConfig,
): Promise<RequestIdentity> {
  const authenticatedUserId = await sessionUserId(request, auth, config);

  const tenantId = header(request, "x-tenant-id");
  if (!tenantId) {
    // The active tenant is still header-driven until membership lands (T08).
    throw new UnauthorizedError("Missing tenant context (x-tenant-id until T08 membership).");
  }

  return {
    tenantId,
    userId: authenticatedUserId ?? header(request, "x-user-id"),
    locationId: header(request, "x-location-id"),
  };
}
