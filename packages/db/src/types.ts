import type postgres from "postgres";

/** A postgres.js client. Defined here (not in client.ts) so schema modules can
 * reference it without creating an import cycle back to the Drizzle client. */
export type Sql = postgres.Sql;
export type SqlOptions = postgres.Options<Record<string, never>>;
