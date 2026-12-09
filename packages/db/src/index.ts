/**
 * @comdigit/db — Drizzle schema, migrations, RLS, per-customer provisioning,
 * seeds, synthetic data and the generated isolation test harness.
 *
 * See docs/manuals/developer/04-database-and-migrations.md.
 */
export const packageName = "@comdigit/db";

export * from "./client.js";
export * from "./env.js";
export * from "./lint/expand-contract.js";
export * from "./migrate.js";
export * from "./names.js";
export * from "./provision.js";
export * from "./schema/index.js";
export * from "./seed/access.js";
export * from "./seed/catalog.js";
export { exampleItemsSeeder } from "./seed/example.js";
export * from "./seed/index.js";
export * from "./seed/licensing.js";
export * from "./seed/pricing.js";
export * from "./seed/tenancy.js";
export * from "./synthetic/index.js";
