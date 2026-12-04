import { createHash } from "node:crypto";
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { openSql, type Sql } from "./client.js";
import "./schema/index.js"; // populate the tenant-table registry
import { applyTenantPolicies } from "./schema/rls.js";

/**
 * Expand/contract migration runner. Applies the ordered SQL files in
 * `packages/db/migrations/` (plain, reviewable SQL — the source of truth for
 * DDL), each in its own transaction, recording what ran in `_db_migrations`.
 * After the files, it (re)applies the cross-cutting RLS / trigger / grant layer
 * for every table in the tenant-table registry, so a new table inherits
 * isolation without hand-written policy SQL.
 *
 * Run as `migrator_<slug>` — the only role with DDL rights.
 */

export const MIGRATIONS_DIR = fileURLToPath(new URL("../migrations/", import.meta.url));

function listMigrations(dir: string): { id: string; sql: string; checksum: string }[] {
  return readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()
    .map((f) => {
      const sql = readFileSync(join(dir, f), "utf8");
      return { id: f, sql, checksum: createHash("sha256").update(sql).digest("hex") };
    });
}

export interface MigrateResult {
  applied: string[];
  skipped: string[];
}

/** Apply all pending migrations on an already-open migrator connection. */
export async function runMigrations(
  sql: Sql,
  slug: string,
  dir = MIGRATIONS_DIR,
): Promise<MigrateResult> {
  await sql.unsafe(`
    CREATE TABLE IF NOT EXISTS _db_migrations (
      id text PRIMARY KEY,
      checksum text NOT NULL,
      applied_at timestamptz NOT NULL DEFAULT now()
    )
  `);

  const result: MigrateResult = { applied: [], skipped: [] };
  const migrations = listMigrations(dir);

  for (const m of migrations) {
    const existing = await sql`SELECT checksum FROM _db_migrations WHERE id = ${m.id}`;
    const prior = existing[0];
    if (prior) {
      if (prior.checksum !== m.checksum) {
        throw new Error(
          `Migration ${m.id} was already applied with a different checksum — ` +
            "migrations are immutable once released (expand/contract: add a new file).",
        );
      }
      result.skipped.push(m.id);
      continue;
    }
    await sql.begin(async (tx) => {
      await tx.unsafe(m.sql);
      await tx`INSERT INTO _db_migrations (id, checksum) VALUES (${m.id}, ${m.checksum})`;
    });
    result.applied.push(m.id);
  }

  // Cross-cutting isolation layer, derived from the schema registry (idempotent).
  await applyTenantPolicies(sql, slug);
  return result;
}

/** Open a migrator connection, run migrations, close. */
export async function migrate(
  migratorUrl: string,
  slug: string,
  dir = MIGRATIONS_DIR,
): Promise<MigrateResult> {
  const sql = openSql(migratorUrl);
  try {
    return await runMigrations(sql, slug, dir);
  } finally {
    await sql.end();
  }
}
