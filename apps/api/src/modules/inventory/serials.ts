import type {
  CreateSerialBody,
  Movement,
  SellSerialBody,
  Serial,
  SerialConflict,
  SetSerialStatusBody,
} from "@comdigit/contracts";
import { isValidSerialNumber } from "@comdigit/core";
import { ApiError, BadRequestError, ConflictError, NotFoundError } from "../../errors.js";
import { assertLocationAllowed, permittedLocations } from "../../location-scope.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record as auditRecord } from "../audit/index.js";
import { isModuleEnabled } from "../settings/index.js";

/**
 * The serial/IMEI lifecycle and warranty surface of the `inventory` module (T17).
 * Serials are a licensed feature (`serials-warranty`), gated here in the service
 * (the catalogue gates the product flag the same way). The online "a serial can't
 * be sold twice" guard is a conditional status UPDATE; the offline double-sale
 * (sync-protocol C5) is queued in `serial_conflicts` for manager resolution.
 */

const SERIALS_MODULE = "serials-warranty";

class SerialsDisabledError extends ApiError {
  constructor() {
    super({
      status: 422,
      code: "module-feature-disabled",
      title: "Unprocessable Entity",
      detail: "Serials and warranty require the 'serials-warranty' module, which is not enabled.",
    });
  }
}

async function assertSerialsEnabled(ctx: RouteContext): Promise<void> {
  if (!(await isModuleEnabled(ctx.tx, ctx.tenantId, SERIALS_MODULE))) {
    throw new SerialsDisabledError();
  }
}

type SerialRow = {
  id: string;
  variant_id: string;
  serial: string;
  serial_type: Serial["serialType"];
  status: Serial["status"];
  location_id: string | null;
  sale_id: string | null;
  customer_id: string | null;
  customer_name: string | null;
  sold_at: Date | null;
  warranty_start: string | Date | null;
  warranty_end: string | Date | null;
  note: string | null;
};
/** A `date` column is returned as a Date by postgres.js; render it as YYYY-MM-DD. */
const toDateString = (v: string | Date | null): string | null =>
  v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
const toSerial = (r: SerialRow): Serial => ({
  id: r.id,
  variantId: r.variant_id,
  serial: r.serial,
  serialType: r.serial_type,
  status: r.status,
  locationId: r.location_id,
  saleId: r.sale_id,
  customerId: r.customer_id,
  customerName: r.customer_name,
  soldAt: r.sold_at ? new Date(r.sold_at).toISOString() : null,
  warrantyStart: toDateString(r.warranty_start),
  warrantyEnd: toDateString(r.warranty_end),
  note: r.note,
});

function asDbError(err: unknown): never {
  const e = err as { code?: string; constraint_name?: string };
  if (e?.code === "23505")
    throw new ConflictError("That serial is already registered.", "serial-taken");
  if (e?.code === "23503")
    throw new BadRequestError("A referenced variant or location does not exist for this tenant.");
  throw err;
}

/** 403 for a serial held at another location. One at no location yet is open to all. */
function assertSerialAllowed(ctx: RouteContext, locationId: string | null): void {
  if (locationId) assertLocationAllowed(ctx, locationId);
}

/** Lock a serial for a change, after checking the caller may act where it is now. */
async function lockSerial(ctx: RouteContext, id: string): Promise<void> {
  const rows = (await ctx.tx`
    select location_id from serials where id = ${id} for update
  `) as unknown as { location_id: string | null }[];
  if (!rows[0]) throw new NotFoundError(`serial ${id} not found`);
  assertSerialAllowed(ctx, rows[0].location_id);
}

// --- CRUD ------------------------------------------------------------------

export async function createSerial(ctx: RouteContext, body: CreateSerialBody): Promise<Serial> {
  await assertSerialsEnabled(ctx);
  if (!isValidSerialNumber(body.serial, body.serialType)) {
    throw new BadRequestError(
      body.serialType === "imei"
        ? "That IMEI is not valid (must be 15 digits with a valid check digit)."
        : "That serial number is not valid.",
    );
  }
  try {
    const rows = (await ctx.tx`
      insert into serials (tenant_id, variant_id, serial, serial_type, location_id, note)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${body.variantId}, ${body.serial.trim()}, ${body.serialType}, ${body.locationId ?? null}, ${body.note ?? null})
      returning id, variant_id, serial, serial_type, status, location_id, sale_id,
      customer_id, customer_name, sold_at, warranty_start, warranty_end, note
    `) as unknown as SerialRow[];
    return toSerial(rows[0] as SerialRow);
  } catch (err) {
    asDbError(err);
  }
}

export async function getSerialById(ctx: RouteContext, id: string): Promise<Serial> {
  const rows = (await ctx.tx`
    select id, variant_id, serial, serial_type, status, location_id, sale_id,
      customer_id, customer_name, sold_at, warranty_start, warranty_end, note from serials where id = ${id}
  `) as unknown as SerialRow[];
  if (!rows[0]) throw new NotFoundError(`serial ${id} not found`);
  assertSerialAllowed(ctx, rows[0].location_id);
  return toSerial(rows[0]);
}

async function findBySerial(ctx: RouteContext, serial: string): Promise<SerialRow | undefined> {
  const rows = (await ctx.tx`
    select id, variant_id, serial, serial_type, status, location_id, sale_id,
      customer_id, customer_name, sold_at, warranty_start, warranty_end, note from serials where serial = ${serial.trim()}
  `) as unknown as SerialRow[];
  return rows[0];
}

export interface ListSerialsArgs {
  variantId?: string | undefined;
  status?: Serial["status"] | undefined;
  limit: number;
  offset: number;
}
export async function listSerials(
  ctx: RouteContext,
  args: ListSerialsArgs,
): Promise<{ serials: Serial[]; total: number }> {
  const variant = args.variantId ?? null;
  const status = args.status ?? null;
  const locs = permittedLocations(ctx);
  const totalRows = (await ctx.tx`
    select count(*)::int as n from serials
    where (${variant}::uuid is null or variant_id = ${variant})
      and (${status}::serial_status is null or status = ${status})
      and (${locs}::uuid[] is null or location_id is null or location_id = any(${locs}::uuid[]))
  `) as unknown as { n: number }[];
  const rows = (await ctx.tx`
    select id, variant_id, serial, serial_type, status, location_id, sale_id,
      customer_id, customer_name, sold_at, warranty_start, warranty_end, note from serials
    where (${variant}::uuid is null or variant_id = ${variant})
      and (${status}::serial_status is null or status = ${status})
      and (${locs}::uuid[] is null or location_id is null or location_id = any(${locs}::uuid[]))
    order by serial asc limit ${args.limit} offset ${args.offset}
  `) as unknown as SerialRow[];
  return { serials: rows.map(toSerial), total: totalRows[0]?.n ?? 0 };
}

// --- Sell / status ---------------------------------------------------------

/** Months added to a start date, as a `date`-safe ISO (yyyy-mm-dd) string. */
function addMonths(startIso: string, months: number): string {
  const d = new Date(`${startIso}T00:00:00Z`);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d.toISOString().slice(0, 10);
}

/**
 * Mark a serial sold. The guard against selling it twice online is the
 * conditional UPDATE (`status <> 'sold'`): a second attempt matches no row, so we
 * re-read and raise a 409. Warranty end is taken from the body, or derived from
 * the product's `warranty_months` when a start is given and no end is supplied.
 */
export async function sellSerial(
  ctx: RouteContext,
  id: string,
  body: SellSerialBody,
): Promise<Serial> {
  await assertSerialsEnabled(ctx);
  await lockSerial(ctx, id);

  let warrantyEnd = body.warrantyEnd ?? null;
  const warrantyStart = body.warrantyStart ?? null;
  if (warrantyStart && !warrantyEnd) {
    const months = (await ctx.tx`
      select p.warranty_months from serials s
      join variants v on v.id = s.variant_id
      join products p on p.id = v.product_id
      where s.id = ${id}
    `) as unknown as { warranty_months: number | null }[];
    const m = months[0]?.warranty_months;
    if (m && m > 0) warrantyEnd = addMonths(warrantyStart, m);
  }

  const rows = (await ctx.tx`
    update serials set
      status = 'sold',
      sale_id = ${body.saleId ?? null},
      customer_id = ${body.customerId ?? null},
      customer_name = ${body.customerName ?? null},
      sold_at = now(),
      warranty_start = ${warrantyStart},
      warranty_end = ${warrantyEnd},
      location_id = ${body.locationId ?? ctx.tx`location_id`}
    where id = ${id} and status <> 'sold'
    returning id, variant_id, serial, serial_type, status, location_id, sale_id,
      customer_id, customer_name, sold_at, warranty_start, warranty_end, note
  `) as unknown as SerialRow[];

  // The row exists (locked above), so no match means it is already sold.
  if (!rows[0]) throw new ConflictError("That serial is already sold.", "serial-already-sold");
  return toSerial(rows[0]);
}

export async function setSerialStatus(
  ctx: RouteContext,
  id: string,
  body: SetSerialStatusBody,
): Promise<Serial> {
  await assertSerialsEnabled(ctx);
  await lockSerial(ctx, id);
  const rows = (await ctx.tx`
    update serials set status = ${body.status},
      location_id = ${body.locationId ?? ctx.tx`location_id`},
      note = ${body.note === undefined ? ctx.tx`note` : (body.note ?? null)}
    where id = ${id}
    returning id, variant_id, serial, serial_type, status, location_id, sale_id,
      customer_id, customer_name, sold_at, warranty_start, warranty_end, note
  `) as unknown as SerialRow[];
  if (!rows[0]) throw new NotFoundError(`serial ${id} not found`);
  return toSerial(rows[0]);
}

// --- History & warranty ----------------------------------------------------

type MovementRow = {
  id: string;
  variant_id: string;
  location_id: string;
  batch_id: string | null;
  serial_id: string | null;
  qty_milli: string;
  unit_cost_minor: string | null;
  currency: string;
  reason: Movement["reason"];
  ref_type: string | null;
  ref_id: string | null;
  note: string | null;
  occurred_at: Date;
};

export async function serialHistory(
  ctx: RouteContext,
  serial: string,
): Promise<{ serial: Serial; movements: Movement[] }> {
  const row = await findBySerial(ctx, serial);
  if (!row) throw new NotFoundError(`serial ${serial} not found`);
  assertSerialAllowed(ctx, row.location_id);
  const locs = permittedLocations(ctx);
  const movements = (await ctx.tx`
    select id, variant_id, location_id, batch_id, serial_id,
      (qty_milli * 1000)::bigint as qty_milli, unit_cost_minor, currency, reason,
      ref_type, ref_id, note, occurred_at
    from stock_movements
    where serial_id = ${row.id} and (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
    order by occurred_at asc, row_version asc
  `) as unknown as MovementRow[];
  return {
    serial: toSerial(row),
    movements: movements.map((m) => ({
      id: m.id,
      variantId: m.variant_id,
      locationId: m.location_id,
      batchId: m.batch_id,
      serialId: m.serial_id,
      qtyMilli: Number(m.qty_milli),
      unitCostMinor: m.unit_cost_minor === null ? null : Number(m.unit_cost_minor),
      currency: m.currency,
      reason: m.reason,
      refType: m.ref_type,
      refId: m.ref_id,
      note: m.note,
      occurredAt: new Date(m.occurred_at).toISOString(),
    })),
  };
}

export interface WarrantyLookup {
  serial: Serial;
  warrantyEnd: string | null;
  inWarranty: boolean;
  saleId: string | null;
  customerId: string | null;
  customerName: string | null;
}
export async function warrantyLookup(ctx: RouteContext, serial: string): Promise<WarrantyLookup> {
  const row = await findBySerial(ctx, serial);
  if (!row) throw new NotFoundError(`serial ${serial} not found`);
  assertSerialAllowed(ctx, row.location_id);
  const s = toSerial(row);
  const today = new Date().toISOString().slice(0, 10);
  const inWarranty = s.warrantyEnd != null && s.warrantyEnd >= today;
  return {
    serial: s,
    warrantyEnd: s.warrantyEnd,
    inWarranty,
    saleId: s.saleId,
    customerId: s.customerId,
    customerName: s.customerName,
  };
}

// --- Conflicts (sync C5) ---------------------------------------------------

type ConflictRow = {
  id: string;
  serial: string;
  serial_id: string | null;
  reason: string;
  status: "open" | "resolved";
  details: Record<string, unknown>;
  resolution: string | null;
  resolved_at: Date | null;
};
const toConflict = (r: ConflictRow): SerialConflict => ({
  id: r.id,
  serial: r.serial,
  serialId: r.serial_id,
  reason: r.reason,
  status: r.status,
  details: r.details ?? {},
  resolution: r.resolution,
  resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
});

/**
 * Queue a serial conflict (sync-protocol C5): the same serial sold twice offline.
 * Both sales stand; a manager resolves the conflict. The sync push path calls
 * this; it is idempotent-friendly (a duplicate open conflict for the same serial
 * is allowed — resolution handles the set).
 */
export async function queueSerialConflict(
  ctx: RouteContext,
  input: {
    serial: string;
    reason: string;
    serialId?: string | null;
    details?: Record<string, unknown>;
  },
): Promise<SerialConflict> {
  const existing = await findBySerial(ctx, input.serial);
  const rows = (await ctx.tx`
    insert into serial_conflicts (tenant_id, serial, serial_id, reason, details)
    values (nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${input.serial.trim()}, ${input.serialId ?? existing?.id ?? null}, ${input.reason},
      ${ctx.tx.json((input.details ?? {}) as never)})
    returning id, serial, serial_id, reason, status, details, resolution, resolved_at
  `) as unknown as ConflictRow[];
  return toConflict(rows[0] as ConflictRow);
}

export async function listSerialConflicts(
  ctx: RouteContext,
  status?: "open" | "resolved",
): Promise<SerialConflict[]> {
  const st = status ?? null;
  const locs = permittedLocations(ctx);
  const rows = (await ctx.tx`
    select c.id, c.serial, c.serial_id, c.reason, c.status, c.details, c.resolution, c.resolved_at
    from serial_conflicts c
    left join serials s on s.id = c.serial_id
    where (${st}::serial_conflict_status is null or c.status = ${st})
      and (${locs}::uuid[] is null or s.location_id is null or s.location_id = any(${locs}::uuid[]))
    order by c.created_at desc limit 1000
  `) as unknown as ConflictRow[];
  return rows.map(toConflict);
}

/** Resolve a serial conflict (sensitive, audited). */
export async function resolveSerialConflict(
  ctx: RouteContext,
  id: string,
  resolution: string,
): Promise<SerialConflict> {
  const found = (await ctx.tx`
    select s.location_id from serial_conflicts c
    left join serials s on s.id = c.serial_id
    where c.id = ${id}
  `) as unknown as { location_id: string | null }[];
  if (!found[0]) throw new NotFoundError(`serial conflict ${id} not found`);
  assertSerialAllowed(ctx, found[0].location_id);
  const rows = (await ctx.tx`
    update serial_conflicts set status = 'resolved', resolution = ${resolution},
      resolved_by = ${ctx.userId ?? null}, resolved_at = now()
    where id = ${id} and status = 'open'
    returning id, serial, serial_id, reason, status, details, resolution, resolved_at
  `) as unknown as ConflictRow[];
  if (!rows[0]) throw new ConflictError("That conflict is already resolved.");
  await auditRecord(ctx.tx, ctx.tenantId, {
    action: "inventory.serial_conflict.resolve",
    entityType: "serial_conflict",
    entityId: id,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    reason: resolution,
    afterSummary: { serial: rows[0].serial, resolution },
  });
  return toConflict(rows[0]);
}
