import { defineConfig } from "drizzle-kit";

/**
 * Authoring aid only. `drizzle-kit generate` can diff the Drizzle schema to
 * draft migration SQL, but the committed SQL in `migrations/` is the source of
 * truth (RLS, triggers and grants are not expressible in the Drizzle schema and
 * are applied from the registry by `migrate()`). Review generated SQL by hand
 * and keep it expand/contract-safe (see src/lint).
 */
export default defineConfig({
  dialect: "postgresql",
  schema: "./src/schema/index.ts",
  out: "./migrations",
  casing: "snake_case",
});
