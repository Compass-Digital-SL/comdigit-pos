import { openSql, type Sql } from "@comdigit/db";

/**
 * The database accessor (ADR-0005). The API connects as the application role
 * (`app_<slug>` — no BYPASSRLS, no DDL) and runs **every** query inside a
 * transaction that has first done `SET LOCAL app.tenant_id` (and `app.user_id`
 * / `app.location_id`). Without those, RLS returns no rows.
 *
 * `TenantTx` is a *branded* handle: the only value of this type is produced by
 * {@link runInTenantTx} inside a live, tenant-scoped transaction. Module
 * services accept a `TenantTx` and nothing else, so there is no way to issue a
 * query outside a tenant transaction through this accessor — the brand cannot
 * be constructed by application code, and no un-scoped query function is
 * exported from the package.
 */

declare const TenantTxBrand: unique symbol;
export type TenantTx = Sql & { readonly [TenantTxBrand]: true };

/** Fields set with `SET LOCAL` on every request transaction. */
export interface TenantGucs {
  tenantId: string;
  userId?: string | undefined;
  locationId?: string | undefined;
}

/** The outcome of resolving a user's access to a tenant (T08 membership gate). */
export interface TenantAccess {
  /** The user has an active membership of the tenant, or is a platform admin. */
  allowed: boolean;
  /** Compass staff (platform role): allowed into any tenant without a membership. */
  isPlatformAdmin: boolean;
  /** The membership's default location, used when the request sets none. */
  defaultLocationId: string | undefined;
}

/**
 * A thin owner of the app-role connection pool. The raw `Sql` is private: the
 * only way to get a queryable handle is through {@link runInTenantTx}, which
 * always opens a transaction and sets the tenant GUCs first.
 */
export class TenantDatabase {
  readonly #sql: Sql;

  constructor(url: string) {
    // postgres.js; app role. `openSql` uses max: 1 per client, so we create a
    // small pool here for the API by raising max.
    this.#sql = openSql(url, { max: 10 });
  }

  /**
   * Reserve a connection, open a transaction, set the tenant GUCs transaction-
   * locally, and run `fn` with the transaction as a {@link TenantTx}. Commits on
   * success, rolls back on error, and always releases the connection.
   */
  async runInTenantTx<T>(gucs: TenantGucs, fn: (tx: TenantTx) => Promise<T>): Promise<T> {
    const reserved = await this.#sql.reserve();
    try {
      await reserved`begin`;
      try {
        await reserved`select set_config('app.tenant_id', ${gucs.tenantId}, true)`;
        if (gucs.userId) await reserved`select set_config('app.user_id', ${gucs.userId}, true)`;
        if (gucs.locationId)
          await reserved`select set_config('app.location_id', ${gucs.locationId}, true)`;
        const result = await fn(reserved as unknown as TenantTx);
        await reserved`commit`;
        return result;
      } catch (err) {
        await reserved`rollback`;
        throw err;
      }
    } finally {
      reserved.release();
    }
  }

  /**
   * Resolve whether `userId` may act for `tenantId` (T08). The membership lookup
   * runs under RLS scoped to the target tenant, so a user only ever matches a
   * membership row that belongs to that tenant; `platform_admin` is a global
   * table (Compass staff) checked in the same transaction. This is the gate
   * behind the "no active membership ⇒ no access" rule; cross-tenant *resource*
   * access is denied separately by RLS (a hidden row reads as 404, not 403).
   */
  async resolveAccess(tenantId: string, userId: string): Promise<TenantAccess> {
    const reserved = await this.#sql.reserve();
    try {
      await reserved`begin`;
      try {
        await reserved`select set_config('app.tenant_id', ${tenantId}, true)`;
        const members = await reserved<{ default_location_id: string | null }[]>`
          select default_location_id from memberships
          where user_id = ${userId} and status = 'active'
          limit 1
        `;
        const admins = await reserved`
          select 1 from platform_admin where user_id = ${userId} limit 1
        `;
        await reserved`commit`;
        const membership = members[0];
        const isPlatformAdmin = admins.length > 0;
        return {
          allowed: Boolean(membership) || isPlatformAdmin,
          isPlatformAdmin,
          defaultLocationId: membership?.default_location_id ?? undefined,
        };
      } catch (err) {
        await reserved`rollback`;
        throw err;
      }
    } finally {
      reserved.release();
    }
  }

  /** Liveness probe: a cheap query on the app connection (no tenant scope). */
  async ping(): Promise<void> {
    await this.#sql`select 1`;
  }

  async close(): Promise<void> {
    await this.#sql.end();
  }
}
