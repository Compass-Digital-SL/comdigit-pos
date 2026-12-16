/**
 * The `impersonation` module (T12) — consented, time-boxed, audited support
 * impersonation (security.md). Consent and session lifecycle live in the
 * service; the request pipeline (register-routes) resolves an active session's
 * token into the acting identity via `TenantDatabase.resolveImpersonation`.
 */

export { impersonationRoutes } from "./routes.js";
