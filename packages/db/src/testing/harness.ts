import { randomBytes } from "node:crypto";
import { openSql, type Sql } from "../client.js";
import { type AdminConnection, adminConnection, roleUrl } from "../env.js";
import { migrate } from "../migrate.js";
import {
  applySearchLeakproof,
  type CustomerCredentials,
  createCustomerDatabase,
  dropCustomerDatabase,
} from "../provision.js";

/**
 * Per-test-file database harness. Each file provisions its own isolated
 * customer database(s), migrates (and seeds) them, hands back role-scoped SQL
 * clients, and tears everything down in one call — so tests never share state.
 */

export interface TestCustomer {
  creds: CustomerCredentials;
  /** Lazily-opened role clients. Closed by {@link cleanup}. */
  app(): Sql;
  migrator(): Sql;
  readonly(): Sql;
  cleanup(): Promise<void>;
}

/** A random, SQL-safe slug for a throwaway test database. */
export function randomSlug(prefix = "t"): string {
  return `${prefix}_${randomBytes(5).toString("hex")}`;
}

/**
 * Provision + migrate a throwaway customer database for a test file. Call
 * `await customer.cleanup()` in `afterAll`.
 */
export async function provisionTestCustomer(
  opts: { slug?: string; admin?: AdminConnection; migrateDb?: boolean } = {},
): Promise<TestCustomer> {
  const admin = opts.admin ?? adminConnection();
  const slug = opts.slug ?? randomSlug();
  const creds = await createCustomerDatabase(slug, { admin, dropFirst: true });

  if (opts.migrateDb !== false) {
    await migrate(creds.roles.migrator.url, slug);
    // Superuser step (post-migrate): make the catalogue search path leakproof so
    // its GIN index is usable under FORCE RLS (T13). Mirrors production
    // provisioning. Best-effort — skipped if the admin role lacks superuser.
    try {
      await applySearchLeakproof(roleUrl(admin, admin.user, admin.password, creds.database), admin);
    } catch {
      // Non-superuser admin (rare in tests): search still works, just seq-scans.
    }
  }

  const clients: Sql[] = [];
  const open = (url: string) => {
    const sql = openSql(url);
    clients.push(sql);
    return sql;
  };

  return {
    creds,
    app: () => open(creds.roles.app.url),
    migrator: () => open(creds.roles.migrator.url),
    readonly: () => open(creds.roles.readonly.url),
    async cleanup() {
      await Promise.allSettled(clients.map((c) => c.end()));
      await dropCustomerDatabase(slug, { admin });
    },
  };
}

/**
 * Run `fn` inside a transaction with `app.tenant_id` set (and optionally
 * `app.user_id`), exactly as the API does per request. The GUC is transaction-
 * local, so it is cleared on commit/rollback.
 */
export async function asTenant<T>(
  sql: Sql,
  tenantId: string,
  fn: (tx: Sql) => Promise<T>,
  userId?: string,
): Promise<T> {
  return sql.begin(async (tx) => {
    await tx`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    if (userId) await tx`SELECT set_config('app.user_id', ${userId}, true)`;
    return fn(tx as unknown as Sql);
  }) as Promise<T>;
}
