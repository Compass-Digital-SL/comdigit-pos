import type { Sql } from "../client.js";

/**
 * Seed framework. A seeder is a named unit that populates reference or template
 * data inside one tenant. Seeders run inside a transaction with the tenant GUC
 * set, so they are subject to the same RLS as the application — a seeder cannot
 * accidentally write across tenants.
 *
 * Template configuration (YAML) seeding arrives with modules/templates (T10/T38);
 * this is the mechanism those build on.
 */

export interface SeedContext {
  /** Transaction-scoped SQL client with `app.tenant_id` already set. */
  sql: Sql;
  tenantId: string;
}

export interface Seeder {
  name: string;
  run(ctx: SeedContext): Promise<void>;
}

export function defineSeeder(seeder: Seeder): Seeder {
  return seeder;
}

export interface SeedResult {
  ran: string[];
}

/**
 * Run seeders for one tenant. Each seeder gets its own transaction with
 * `SET LOCAL app.tenant_id`, so RLS applies and a failure rolls back cleanly.
 * `sql` must be an `app_<slug>` (or migrator) connection.
 */
export async function runSeeders(
  sql: Sql,
  tenantId: string,
  seeders: Seeder[],
): Promise<SeedResult> {
  const ran: string[] = [];
  for (const seeder of seeders) {
    await sql.begin(async (tx) => {
      await tx`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
      await seeder.run({ sql: tx as unknown as Sql, tenantId });
    });
    ran.push(seeder.name);
  }
  return { ran };
}
