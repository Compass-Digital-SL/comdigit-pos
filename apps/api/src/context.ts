import type { FastifyRequest } from "fastify";
import { UnauthorizedError } from "./errors.js";

/**
 * Request identity resolution.
 *
 * **Stub (T05).** Real identity — session cookie or device token → tenant,
 * user, location — arrives with auth in T07 and device enrolment in T20. Until
 * then the skeleton reads identity from request headers so modules, the tenant
 * transaction and RLS can be built and tested end to end:
 *   - `x-tenant-id`   (uuid, required for tenant-scoped routes)
 *   - `x-user-id`     (uuid, optional)
 *   - `x-location-id` (uuid, optional)
 *
 * When T07 lands, only this function changes; every route keeps working.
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

export function resolveIdentity(request: FastifyRequest): RequestIdentity {
  const tenantId = header(request, "x-tenant-id");
  if (!tenantId) {
    // Until T07, a tenant-scoped route needs the stub header. Modelled as 401
    // because in the real system this is "not authenticated".
    throw new UnauthorizedError("Missing tenant context (x-tenant-id stub header until T07 auth).");
  }
  return {
    tenantId,
    userId: header(request, "x-user-id"),
    locationId: header(request, "x-location-id"),
  };
}
