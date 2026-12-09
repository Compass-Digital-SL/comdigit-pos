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
  { operationId: "get_example_items_id", method: "GET", path: "/example/items/{id}", summary: "Get one example item by id." },
  { operationId: "get_example_items", method: "GET", path: "/example/items", summary: "List example items for the tenant." },
  { operationId: "post_example_items", method: "POST", path: "/example/items", summary: "Create an example item (supports Idempotency-Key; emits an outbox event)." },
  { operationId: "get_identity_me", method: "GET", path: "/identity/me", summary: "Return the currently authenticated staff user." },
  { operationId: "post_identity_sessions_revoke", method: "POST", path: "/identity/sessions/revoke", summary: "Revoke one of the user's sessions, or every other session." },
  { operationId: "get_identity_sessions", method: "GET", path: "/identity/sessions", summary: "List the authenticated user's active sessions." },
  { operationId: "post_impersonation_consent_revoke", method: "POST", path: "/impersonation/consent/revoke", summary: "Revoke consent and end any live impersonation sessions." },
  { operationId: "get_impersonation_consent", method: "GET", path: "/impersonation/consent", summary: "Read the current support-impersonation consent grant." },
  { operationId: "post_impersonation_consent", method: "POST", path: "/impersonation/consent", summary: "Grant time-boxed consent for support impersonation (≤ 4 h)." },
  { operationId: "post_impersonation_sessions_end", method: "POST", path: "/impersonation/sessions/end", summary: "Platform staff: end the caller's live impersonation session(s)." },
  { operationId: "post_impersonation_sessions", method: "POST", path: "/impersonation/sessions", summary: "Platform staff: start an impersonation session against active consent." },
  { operationId: "get_impersonation_status", method: "GET", path: "/impersonation/status", summary: "The active impersonation on the current request (for the UI banner)." },
  { operationId: "post_invitations_invitationId_cancel", method: "POST", path: "/invitations/{invitationId}/cancel", summary: "Cancel a pending invitation." },
  { operationId: "post_invitations_invitationId_resend", method: "POST", path: "/invitations/{invitationId}/resend", summary: "Re-issue a pending invitation's link and resend the email." },
  { operationId: "post_invitations_accept", method: "POST", path: "/invitations/accept", summary: "Accept an invitation: create the account and activate the membership." },
  { operationId: "get_invitations", method: "GET", path: "/invitations", summary: "List invitations (pending and recent)." },
  { operationId: "get_licence", method: "GET", path: "/licence", summary: "The current licence status (demo mode when none installed)." },
  { operationId: "post_licence", method: "POST", path: "/licence", summary: "Install or replace the signed licence (platform role; verified offline)." },
  { operationId: "get_me_capabilities", method: "GET", path: "/me/capabilities", summary: "The authenticated member's modules, permissions, limits and key settings." },
  { operationId: "get_me_permissions", method: "GET", path: "/me/permissions", summary: "Return the authenticated member's effective permissions and discount limits." },
  { operationId: "post_modules_id_disable", method: "POST", path: "/modules/{id}/disable", summary: "Disable a licensable module (no enabled module may depend on it)." },
  { operationId: "post_modules_id_enable", method: "POST", path: "/modules/{id}/enable", summary: "Enable a licensable module (must be licensed; dependencies must be enabled)." },
  { operationId: "get_modules", method: "GET", path: "/modules", summary: "Every module's licensed/enabled state for the tenant." },
  { operationId: "delete_roles_roleId", method: "DELETE", path: "/roles/{roleId}", summary: "Delete an unassigned custom role." },
  { operationId: "put_roles_roleId", method: "PUT", path: "/roles/{roleId}", summary: "Edit a custom role (system roles are read-only)." },
  { operationId: "get_roles", method: "GET", path: "/roles", summary: "List the tenant's roles (system + custom) with their permissions." },
  { operationId: "post_roles", method: "POST", path: "/roles", summary: "Create a custom role (escalation-guarded: only permissions the caller holds)." },
  { operationId: "get_settings_module", method: "GET", path: "/settings/{module}", summary: "Resolved settings for a module at the request's scope (platform→tenant→location→terminal)." },
  { operationId: "put_settings_module", method: "PUT", path: "/settings/{module}", summary: "Store a settings override at a scope (validated against the module schema)." },
  { operationId: "get_tenancy_locations_id", method: "GET", path: "/tenancy/locations/{id}", summary: "Get one location by id." },
  { operationId: "get_tenancy_locations", method: "GET", path: "/tenancy/locations", summary: "List the tenant's locations." },
  { operationId: "post_tenancy_locations", method: "POST", path: "/tenancy/locations", summary: "Create a location (supports Idempotency-Key; emits an outbox event)." },
  { operationId: "get_tenancy_terminals_id", method: "GET", path: "/tenancy/terminals/{id}", summary: "Get one terminal by id." },
  { operationId: "get_tenancy_terminals", method: "GET", path: "/tenancy/terminals", summary: "List the tenant's terminals." },
  { operationId: "post_tenancy_terminals", method: "POST", path: "/tenancy/terminals", summary: "Create a terminal tied to a location (supports Idempotency-Key; emits an outbox event)." },
  { operationId: "post_users_userId_pin", method: "POST", path: "/users/{userId}/pin", summary: "Set or reset a user's POS PIN (stored hashed; distributed per device at T20)." },
  { operationId: "post_users_userId_reset-2fa", method: "POST", path: "/users/{userId}/reset-2fa", summary: "Reset a user's two-factor enrolment (forces re-setup)." },
  { operationId: "put_users_userId_roles", method: "PUT", path: "/users/{userId}/roles", summary: "Replace a user's role assignments (escalation-guarded)." },
  { operationId: "post_users_userId_status", method: "POST", path: "/users/{userId}/status", summary: "Deactivate or reactivate a user (deactivation revokes sessions and PINs)." },
  { operationId: "post_users_invite", method: "POST", path: "/users/invite", summary: "Invite a staff user by email with a role and location scope." },
  { operationId: "get_users", method: "GET", path: "/users", summary: "List the tenant's staff users with their roles and status." },
] as const satisfies readonly ApiEndpoint[];

export type EndpointOperationId = (typeof endpoints)[number]["operationId"];

