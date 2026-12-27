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

/** A role's discount ceiling, aggregated across a user's applicable roles. */
export interface ResolvedDiscountLimits {
  maxLinePpm: number;
  maxOrderPpm: number;
  /** Absolute per-line cap (minor units) as a string, or null. Reserved for T14. */
  maxLineAmountMinor: string | null;
}

/** Where a permission applies: every location, or the listed (lower-case) ids. */
export type LocationScope = "all" | ReadonlySet<string>;

/**
 * The outcome of resolving a user's access to a tenant (T08 membership gate +
 * T09 RBAC). `permissions` is the effective set at `effectiveLocationId`: the
 * union of the user's all-location role grants and the grants scoped to that
 * location. A platform admin's set is empty here (the guard bypasses on
 * `isPlatformAdmin`); callers that need to *list* a platform admin's effective
 * permissions expand them from the catalogue.
 */
export interface TenantAccess {
  /** The user has an active membership of the tenant, or is a platform admin. */
  allowed: boolean;
  /** Compass staff (platform role): allowed into any tenant without a membership. */
  isPlatformAdmin: boolean;
  /** The membership's default location, used when the request sets none. */
  defaultLocationId: string | undefined;
  /** The location the permission set was resolved for (request override ?? default). */
  effectiveLocationId: string | undefined;
  /** Effective permission keys at `effectiveLocationId` (O(1) membership checks). */
  permissions: Set<string>;
  /** Every permission the user holds anywhere, and where (see `location-scope.ts`). */
  grants: ReadonlyMap<string, LocationScope>;
  /** The most generous discount ceiling across the user's applicable roles. */
  discountLimits: ResolvedDiscountLimits;
  /** Whether the user has completed TOTP 2FA enrolment (T12 by-role gate). */
  twoFactorEnabled: boolean;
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
  async resolveAccess(
    tenantId: string,
    userId: string,
    requestedLocationId?: string | undefined,
  ): Promise<TenantAccess> {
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
        // 2FA enrolment flag (RLS-free identity table) for the by-role gate (T12).
        const twofa = await reserved<{ two_factor_enabled: boolean | null }[]>`
          select two_factor_enabled from "user" where id = ${userId} limit 1
        `;
        const membership = members[0];
        const isPlatformAdmin = admins.length > 0;
        const defaultLocationId = membership?.default_location_id ?? undefined;
        // The location the effective permissions apply to: the request's
        // location if set, else the membership default. A location-scoped grant
        // only applies when this matches it (acceptance: location scoping).
        const effectiveLocationId = requestedLocationId ?? defaultLocationId;
        const loc = effectiveLocationId ?? null;

        // One indexed query for every permission and where it applies. A role
        // grant is effective here when it is all-location (location_id IS NULL)
        // or scoped to the effective location.
        const permRows = await reserved<
          { permission: string; everywhere: boolean; locations: string[] | null }[]
        >`
          select rp.permission,
            bool_or(ra.location_id is null) as everywhere,
            array_agg(distinct ra.location_id::text)
              filter (where ra.location_id is not null) as locations
          from role_assignments ra
          join role_permissions rp
            on rp.tenant_id = ra.tenant_id and rp.role_id = ra.role_id
          where ra.user_id = ${userId}
          group by rp.permission
        `;
        const grants = new Map<string, LocationScope>(
          permRows.map((r) => [r.permission, r.everywhere ? "all" : new Set(r.locations)]),
        );
        const here = loc?.toLowerCase();
        const permissions = new Set<string>();
        for (const [permission, scope] of grants) {
          if (scope === "all" || (here && scope.has(here))) permissions.add(permission);
        }
        const limitRows = await reserved<
          { max_line_ppm: number; max_order_ppm: number; max_line_amount_minor: string | null }[]
        >`
          select
            coalesce(max(r.max_line_ppm), 0)::int   as max_line_ppm,
            coalesce(max(r.max_order_ppm), 0)::int  as max_order_ppm,
            max(r.max_line_amount_minor)            as max_line_amount_minor
          from role_assignments ra
          join roles r on r.tenant_id = ra.tenant_id and r.id = ra.role_id
          where ra.user_id = ${userId}
            and (ra.location_id is null or ra.location_id = ${loc})
        `;
        await reserved`commit`;

        const limits = limitRows[0];
        return {
          allowed: Boolean(membership) || isPlatformAdmin,
          isPlatformAdmin,
          defaultLocationId,
          effectiveLocationId,
          permissions,
          grants,
          discountLimits: {
            maxLinePpm: limits?.max_line_ppm ?? 0,
            maxOrderPpm: limits?.max_order_ppm ?? 0,
            maxLineAmountMinor: limits?.max_line_amount_minor ?? null,
          },
          twoFactorEnabled: twofa[0]?.two_factor_enabled ?? false,
        };
      } catch (err) {
        await reserved`rollback`;
        throw err;
      }
    } finally {
      reserved.release();
    }
  }

  /**
   * Resolve an active support-impersonation session (T12). Given the
   * authenticated platform user and the `x-impersonation-token`, returns the
   * tenant user to act *as* when: the authenticated user is a platform admin,
   * and the token names a live (unexpired, un-ended) session they started in
   * this tenant. Any other case returns null and the request proceeds normally.
   * The lookup is tenant-scoped (RLS) so a token is only ever honoured within
   * the tenant that issued it.
   */
  async resolveImpersonation(
    tenantId: string,
    authUserId: string,
    tokenHash: string,
  ): Promise<{ impersonatorUserId: string; targetUserId: string } | null> {
    const reserved = await this.#sql.reserve();
    try {
      await reserved`begin`;
      try {
        await reserved`select set_config('app.tenant_id', ${tenantId}, true)`;
        const admins = await reserved`
          select 1 from platform_admin where user_id = ${authUserId} limit 1
        `;
        if (admins.length === 0) {
          await reserved`commit`;
          return null;
        }
        const rows = await reserved<{ target_user_id: string }[]>`
          select target_user_id from impersonation_sessions
          where token_hash = ${tokenHash}
            and platform_user_id = ${authUserId}
            and ended_at is null
            and expires_at > now()
          limit 1
        `;
        await reserved`commit`;
        const row = rows[0];
        return row ? { impersonatorUserId: authUserId, targetUserId: row.target_user_id } : null;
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
