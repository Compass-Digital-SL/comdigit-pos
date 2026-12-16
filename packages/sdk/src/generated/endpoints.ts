// AUTO-GENERATED from packages/sdk/openapi.json by scripts/generate.mjs.
// Do not edit by hand — run `pnpm --filter @comdigit/sdk generate`.

export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";

export interface ApiEndpoint {
  operationId: string;
  method: HttpMethod;
  path: string;
  summary?: string;
}

export const endpoints = [
  { operationId: "post_access_overrides_consume", method: "POST", path: "/access/overrides/consume", summary: "Consume (verify + mark used) a manager override token." },
  { operationId: "post_access_overrides_request", method: "POST", path: "/access/overrides/request", summary: "Request a single-use manager override token (supervisor authenticates)." },
  { operationId: "get_api_auth_*", method: "GET", path: "/api/auth/{*}" },
  { operationId: "post_api_auth_*", method: "POST", path: "/api/auth/{*}" },
  { operationId: "get_audit_verify", method: "GET", path: "/audit/verify", summary: "Verify the per-tenant audit hash chain (tamper detection)." },
  { operationId: "get_audit", method: "GET", path: "/audit", summary: "Query the audit log (newest first, paged by row_version cursor)." },
  { operationId: "get_identity_me", method: "GET", path: "/identity/me", summary: "Return the currently authenticated staff user." },
  { operationId: "post_identity_sessions_revoke", method: "POST", path: "/identity/sessions/revoke", summary: "Revoke one of the user's sessions, or every other session." },
  { operationId: "get_identity_sessions", method: "GET", path: "/identity/sessions", summary: "List the authenticated user's active sessions." },
  { operationId: "get_licence", method: "GET", path: "/licence", summary: "The current licence status (demo mode when none installed)." },
  { operationId: "post_licence", method: "POST", path: "/licence", summary: "Install or replace the signed licence (platform role; verified offline)." },
  { operationId: "get_me_capabilities", method: "GET", path: "/me/capabilities", summary: "The authenticated member's modules, permissions, limits and key settings." },
  { operationId: "get_me_permissions", method: "GET", path: "/me/permissions", summary: "Return the authenticated member's effective permissions and discount limits." },
  { operationId: "post_modules_id_disable", method: "POST", path: "/modules/{id}/disable", summary: "Disable a licensable module (no enabled module may depend on it)." },
  { operationId: "post_modules_id_enable", method: "POST", path: "/modules/{id}/enable", summary: "Enable a licensable module (must be licensed; dependencies must be enabled)." },
  { operationId: "get_modules", method: "GET", path: "/modules", summary: "Every module's licensed/enabled state for the tenant." },
  { operationId: "get_settings_module", method: "GET", path: "/settings/{module}", summary: "Resolved settings for a module at the request's scope (platform→tenant→location→terminal)." },
  { operationId: "put_settings_module", method: "PUT", path: "/settings/{module}", summary: "Store a settings override at a scope (validated against the module schema)." },
  { operationId: "get_tenancy_locations_id", method: "GET", path: "/tenancy/locations/{id}", summary: "Get one location by id." },
  { operationId: "get_tenancy_locations", method: "GET", path: "/tenancy/locations", summary: "List the tenant's locations." },
  { operationId: "post_tenancy_locations", method: "POST", path: "/tenancy/locations", summary: "Create a location (supports Idempotency-Key; emits an outbox event)." },
  { operationId: "get_tenancy_terminals_id", method: "GET", path: "/tenancy/terminals/{id}", summary: "Get one terminal by id." },
  { operationId: "get_tenancy_terminals", method: "GET", path: "/tenancy/terminals", summary: "List the tenant's terminals." },
  { operationId: "post_tenancy_terminals", method: "POST", path: "/tenancy/terminals", summary: "Create a terminal tied to a location (supports Idempotency-Key; emits an outbox event)." },
] as const satisfies readonly ApiEndpoint[];

export type EndpointOperationId = (typeof endpoints)[number]["operationId"];

