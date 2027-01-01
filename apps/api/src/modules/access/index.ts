/**
 * The `access` module (T09) — RBAC resolution helpers, the `/me/permissions`
 * surface and the manager override flow. Public surface only; other modules
 * import from here, never from `./service.js` internals. The permission
 * catalogue and system roles live in `@comdigit/modules`; the per-request
 * effective set is resolved in `db.resolveAccess` and enforced by the guard.
 */
export { accessRoutes } from "./routes.js";
export {
  consumeOverride,
  contextHash,
  myPermissions,
  OVERRIDE_TTL_SECONDS,
  requestOverride,
  staffHolds,
} from "./service.js";
