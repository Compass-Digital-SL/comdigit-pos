import type { CreateLocation, CreateTerminal, Location, Terminal } from "@comdigit/contracts";
import type { TenantTx } from "../../db.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../errors.js";
import { permittedLocations } from "../../location-scope.js";
import { enqueueOutbox } from "../../outbox.js";
import type { RouteContext } from "../../registry/define-route.js";

/**
 * The `tenancy` module service (T08): the only public surface for locations and
 * terminals (ADR-0002 — modules talk through services, never each other's
 * tables). Every function takes the request's {@link TenantTx}, so all queries
 * run under RLS and there is no un-scoped path. Tenant and membership rows are
 * administered through provisioning/seeds and the back office (T12); this module
 * exposes the per-tenant organisation data the POS and admin need now.
 */

export const LOCATION_CREATED = "tenancy.location.created";
export const TERMINAL_CREATED = "tenancy.terminal.created";

type LocationRow = {
  id: string;
  code: string;
  name: string;
  address: string | null;
  phone: string | null;
  receipt_prefix: string;
};

type TerminalRow = {
  id: string;
  location_id: string;
  kind: Terminal["kind"];
  code: string;
  name: string;
  status: Terminal["status"];
};

function toLocation(row: LocationRow): Location {
  return {
    id: row.id,
    code: row.code,
    name: row.name,
    address: row.address,
    phone: row.phone,
    receiptPrefix: row.receipt_prefix,
  };
}

function toTerminal(row: TerminalRow): Terminal {
  return {
    id: row.id,
    locationId: row.location_id,
    kind: row.kind,
    code: row.code,
    name: row.name,
    status: row.status,
  };
}

/** Map a Postgres unique-violation on a known constraint to a 409 problem. */
function asConflict(err: unknown): never {
  const e = err as { code?: string; constraint_name?: string };
  if (e?.code === "23505") {
    if (e.constraint_name === "locations_tenant_code_key") {
      throw new ConflictError("A location with this code already exists.", "location-code-taken");
    }
    if (e.constraint_name === "locations_tenant_receipt_prefix_key") {
      throw new ConflictError(
        "A location with this receipt prefix already exists.",
        "receipt-prefix-taken",
      );
    }
    if (e.constraint_name === "terminals_tenant_code_key") {
      throw new ConflictError("A terminal with this code already exists.", "terminal-code-taken");
    }
    throw new ConflictError("A record with these unique values already exists.");
  }
  throw err;
}

/** The locations the caller may see. */
export async function listLocations(ctx: RouteContext): Promise<Location[]> {
  const locs = permittedLocations(ctx);
  const rows = (await ctx.tx`
    select id, code, name, address, phone, receipt_prefix
    from locations
    where (${locs}::uuid[] is null or id = any(${locs}::uuid[]))
    order by code asc
    limit 500
  `) as unknown as LocationRow[];
  return rows.map(toLocation);
}

export async function getLocation(tx: TenantTx, id: string): Promise<Location> {
  const rows = (await tx`
    select id, code, name, address, phone, receipt_prefix
    from locations
    where id = ${id}
  `) as unknown as LocationRow[];
  const row = rows[0];
  if (!row) throw new NotFoundError(`location ${id} not found`);
  return toLocation(row);
}

export async function createLocation(tx: TenantTx, input: CreateLocation): Promise<Location> {
  let rows: LocationRow[];
  try {
    rows = (await tx`
      insert into locations (tenant_id, code, name, address, phone, receipt_prefix)
      values (
        nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${input.code}, ${input.name}, ${input.address ?? null},
        ${input.phone ?? null}, ${input.receiptPrefix}
      )
      returning id, code, name, address, phone, receipt_prefix
    `) as unknown as LocationRow[];
  } catch (err) {
    asConflict(err);
  }
  const location = toLocation(rows[0] as LocationRow);
  await enqueueOutbox(tx, LOCATION_CREATED, { id: location.id, code: location.code });
  return location;
}

/** The terminals at the caller's locations. */
export async function listTerminals(ctx: RouteContext): Promise<Terminal[]> {
  const locs = permittedLocations(ctx);
  const rows = (await ctx.tx`
    select id, location_id, kind, code, name, status
    from terminals
    where (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
    order by code asc
    limit 500
  `) as unknown as TerminalRow[];
  return rows.map(toTerminal);
}

export async function getTerminal(tx: TenantTx, id: string): Promise<Terminal> {
  const rows = (await tx`
    select id, location_id, kind, code, name, status
    from terminals
    where id = ${id}
  `) as unknown as TerminalRow[];
  const row = rows[0];
  if (!row) throw new NotFoundError(`terminal ${id} not found`);
  return toTerminal(row);
}

export async function createTerminal(tx: TenantTx, input: CreateTerminal): Promise<Terminal> {
  // The location must belong to this tenant. RLS makes another tenant's location
  // invisible, so this check also blocks cross-tenant linkage (the composite FK
  // is the DB-level backstop). A missing/foreign location is a bad request, not
  // a 404 on the terminal route.
  const loc = (await tx`
    select id from locations where id = ${input.locationId}
  `) as unknown as { id: string }[];
  if (loc.length === 0) {
    throw new BadRequestError(`location ${input.locationId} does not exist for this tenant`);
  }

  let rows: TerminalRow[];
  try {
    rows = (await tx`
      insert into terminals (tenant_id, location_id, kind, code, name)
      values (
        nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${input.locationId}, ${input.kind}, ${input.code}, ${input.name}
      )
      returning id, location_id, kind, code, name, status
    `) as unknown as TerminalRow[];
  } catch (err) {
    asConflict(err);
  }
  const terminal = toTerminal(rows[0] as TerminalRow);
  await enqueueOutbox(tx, TERMINAL_CREATED, { id: terminal.id, code: terminal.code });
  return terminal;
}
