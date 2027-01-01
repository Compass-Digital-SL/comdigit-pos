/**
 * Schema barrel. Importing this module registers every tenant table (via the
 * {@link tenantTable} side effect), which is what `migrate()` and the isolation
 * suite rely on. Add new table modules here as tasks build them.
 */
export * from "./_helpers.js";
export * from "./access.js";
export * from "./audit.js";
export * from "./catalog.js";
export * from "./example-items.js";
export * from "./example-ledger.js";
export * from "./idempotency.js";
export * from "./import.js";
export * from "./inventory.js";
export * from "./licensing.js";
export * from "./outbox.js";
export * from "./payments.js";
export * from "./pricing.js";
export * from "./returns.js";
export * from "./rls.js";
export * from "./sales.js";
export * from "./shifts.js";
export * from "./sync.js";
export * from "./tenancy.js";
export * from "./user-management.js";
