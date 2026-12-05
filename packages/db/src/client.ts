import { drizzle } from "drizzle-orm/postgres-js";
import postgres from "postgres";
import * as schema from "./schema/index.js";
import type { Sql, SqlOptions } from "./types.js";

export type { Sql, SqlOptions } from "./types.js";

/**
 * Open a raw postgres.js client. Callers own the lifecycle and must `await
 * sql.end()`. `max: 1` keeps the test cluster's connection count predictable
 * and makes `SET LOCAL` / session GUCs behave deterministically.
 */
export function openSql(url: string, options: SqlOptions = {}): Sql {
  return postgres(url, { max: 1, onnotice: () => {}, ...options });
}

/** A Drizzle db bound to a postgres.js client, with the full schema registered. */
export function openDb(url: string, options: SqlOptions = {}) {
  const sql = openSql(url, options);
  return { sql, db: drizzle(sql, { schema }) };
}

export type Db = ReturnType<typeof openDb>["db"];
