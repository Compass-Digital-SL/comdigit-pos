import { isSelfServicePermission } from "@comdigit/modules";
import type { LocationScope, TenantAccess } from "./db.js";
import { ForbiddenError, NotFoundError } from "./errors.js";
import type { RouteContext } from "./registry/define-route.js";

/**
 * Location limits (T09). A role assignment covers every location or one, so each
 * permission a user holds has its own {@link LocationScope}. The guard only
 * checks the location in the header; these helpers check the ones a request
 * names, lists or reaches through a record.
 *
 * `register-routes` calls {@link assertRequestLocations} for every route, which
 * covers any `locationId` / `locationIds` field. A service must handle the rest:
 *  - a list: filter by {@link permittedLocations};
 *  - a record found by id: {@link assertLocationAllowed} on its location;
 *  - a location under another name: {@link assertLocationAllowed}, and add the
 *    field to `location-fields.test.ts`.
 *
 * No resolved access means no location is permitted.
 */

const NOWHERE: LocationScope = new Set();

type ScopeContext = Pick<RouteContext, "access" | "permission">;

function scopeOf(access: TenantAccess | undefined, permission: string): LocationScope {
  if (!access) return NOWHERE;
  if (access.isPlatformAdmin) return "all";
  return access.grants.get(permission) ?? NOWHERE;
}

const covers = (scope: LocationScope, locationId: string | null): boolean =>
  scope === "all" || (locationId !== null && scope.has(locationId.toLowerCase()));

/** Does the caller hold `permission` at the location (`null` = at every location)? */
export function holdsAt(ctx: ScopeContext, permission: string, locationId: string | null): boolean {
  return covers(scopeOf(ctx.access, permission), locationId);
}

/**
 * The locations the caller may use this route's permission at, for a SQL filter:
 * `null` means all of them.
 * `where (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))`
 */
export function permittedLocations(ctx: ScopeContext): string[] | null {
  const scope = scopeOf(ctx.access, ctx.permission);
  return scope === "all" ? null : [...scope];
}

/**
 * 403 unless this route's permission covers the location. Pass `null` for a
 * change that applies at every location: only an all-locations role covers it.
 */
export function assertLocationAllowed(ctx: ScopeContext, locationId: string | null): void {
  if (holdsAt(ctx, ctx.permission, locationId)) return;
  throw new ForbiddenError(
    locationId === null
      ? `This applies to every location, and your '${ctx.permission}' permission does not.`
      : `You do not have the '${ctx.permission}' permission at this location.`,
  );
}

/**
 * The tenant's only location, or `null` if it has several. With one shop, a role
 * there and a role at every location reach the same things.
 */
export async function onlyLocationId(ctx: Pick<RouteContext, "tx">): Promise<string | null> {
  const rows = (await ctx.tx`select id from locations limit 2`) as unknown as { id: string }[];
  return rows.length === 1 ? (rows[0]?.id ?? null) : null;
}

/**
 * May the caller set the default prices, which every location uses? Yes with an
 * all-locations role, or a role at the tenant's only location: a one-shop tenant
 * has no other shop to protect, and may have no other kind of price.
 */
export async function maySetDefaultPrices(
  ctx: Pick<RouteContext, "access" | "tx">,
  permission: string,
): Promise<boolean> {
  if (holdsAt({ ...ctx, permission }, permission, null)) return true;
  return holdsAt({ ...ctx, permission }, permission, await onlyLocationId(ctx));
}

/** 403 unless the caller {@link maySetDefaultPrices} with this route's permission. */
export async function assertDefaultPricesAllowed(
  ctx: Pick<RouteContext, "access" | "permission" | "tx">,
): Promise<void> {
  if (!(await maySetDefaultPrices(ctx, ctx.permission))) assertLocationAllowed(ctx, null);
}

/** {@link assertLocationAllowed} for the location a terminal belongs to. */
export async function assertTerminalAllowed(
  ctx: Pick<RouteContext, "access" | "permission" | "tx">,
  terminalId: string,
): Promise<void> {
  if (permittedLocations(ctx) === null) return;
  const rows = (await ctx.tx`
    select location_id from terminals where id::text = ${terminalId.toLowerCase()}
  `) as unknown as { location_id: string }[];
  if (!rows[0]) throw new NotFoundError(`terminal ${terminalId} not found`);
  assertLocationAllowed(ctx, rows[0].location_id);
}

/** Every `locationId` / `locationIds` value in a request part, at any depth. */
function* namedLocations(value: unknown): Generator<string> {
  if (Array.isArray(value)) {
    for (const item of value) yield* namedLocations(item);
  } else if (value !== null && typeof value === "object") {
    for (const [key, child] of Object.entries(value)) {
      if (key === "locationId" && typeof child === "string") yield child;
      else if (key === "locationIds" && Array.isArray(child)) {
        for (const id of child) if (typeof id === "string") yield id;
      } else yield* namedLocations(child);
    }
  }
}

/** 403 if the request names a location the caller's permission does not cover. */
export function assertRequestLocations(ctx: ScopeContext, ...parts: unknown[]): void {
  if (isSelfServicePermission(ctx.permission) || permittedLocations(ctx) === null) return;
  for (const part of parts) {
    for (const locationId of namedLocations(part)) assertLocationAllowed(ctx, locationId);
  }
}
