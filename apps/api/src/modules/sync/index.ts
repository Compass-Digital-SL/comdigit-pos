/**
 * The `sync` module (T20) — the server side of the normative sync protocol
 * (docs/architecture/sync-protocol.md): device enrolment and credentials,
 * snapshot/pull, idempotent push with ordered processing and the sequence-gap
 * window, quarantine, terminal health and the resync epoch. Public surface only:
 * its routes, the command handler registry (so later tasks register their command
 * handlers), and the held-command sweep the worker calls. Other modules register
 * handlers via {@link defaultRegistry}; they never import the internal service.
 */

export type { CommandHandler, HandlerCommand, HandlerCtx, HandlerResult } from "./handlers.js";
export { defaultRegistry, HandlerRegistry, QuarantineError } from "./handlers.js";
export { syncRoutes } from "./routes.js";
export { drainExpiredHolds } from "./service.js";
