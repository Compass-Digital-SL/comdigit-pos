/**
 * @comdigit/api — Fastify modular monolith (+ worker role).
 *
 * Public surface of the API skeleton (T05). The runnable process is `main.ts`;
 * this barrel exposes the building blocks (app factory, config, registry,
 * outbox) for tests and for tooling such as OpenAPI/SDK generation.
 */
export const packageName = "@comdigit/api";

export { type BuiltApp, buildApp } from "./app.js";
export { type AppConfig, loadConfig, type Role } from "./config.js";
export { TenantDatabase, type TenantTx } from "./db.js";
export * from "./errors.js";
export {
  dispatchTenantOutbox,
  enqueueOutbox,
  idempotentConsumer,
  type OutboxConsumer,
  type OutboxMessage,
} from "./outbox.js";
export * from "./registry/index.js";
export { allRoutes } from "./routes.js";
export { dispatchAllTenants } from "./worker/dispatcher.js";
export { buildWorker, OUTBOX_DISPATCH_QUEUE, type WorkerOptions } from "./worker/index.js";
