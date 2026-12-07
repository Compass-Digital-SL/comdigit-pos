/**
 * The `audit` module (T09) — the append-only, tamper-evident audit log. Public
 * surface: its routes, the `record()` helper later tasks call from inside their
 * request transaction, the chain `verifyChain()` job and the `query()` reader.
 * Other modules import from here, never from `./service.js` internals.
 */
export { auditRoutes } from "./routes.js";
export { type AuditInput, computeAuditHash, query, record, verifyChain } from "./service.js";
