import type {
  AdjustmentResponse,
  CreateAdjustment,
  InventorySettings,
  LevelDrift,
  ListMovementsQuery,
  ListSerialsQuery,
  ListStockLevelsQuery,
  RegisterSerial,
  ResolveSerialConflict,
  SellSerial,
  Serial,
  SerialConflict,
  SerialEvent,
  SetReorder,
  StockLevel,
  StockMovement,
  UpdateInventorySettings,
  WarrantyLookup,
} from "@comdigit/contracts";
import { canSellSerial, validateSerial, weightedAverageCost } from "@comdigit/core";
import type { TenantTx } from "../../db.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../errors.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record } from "../audit/index.js";
import { isModuleEnabled } from "../settings/index.js";

/**
 * The `inventory` module service (T17; ADR-0007, ADR-0008). The stock ledger is
 * append-only: `recordMovements` inserts signed movements and maintains the
 * derived `stock_levels` (on-hand quantity + weighted-average cost) in the *same
 * transaction*, so a level always equals its ledger sum. Levels are updated with
 * an atomic `INSERT … ON CONFLICT DO UPDATE` that increments under the row lock,
 * so concurrent sales of the same variant never lose an update. Weighted-average
 * cost is recomputed in SQL with the same half-up formula as
 * `@comdigit/core.weightedAverageCost`, so the server and the offline POS agree.
 *
 * Serials/IMEI (gated by the `serials-warranty` module) carry a lifecycle with an
 * append-only history and a warranty lookup; a serial already sold cannot be sold
 * again online, and a simulated offline double-sale queues a conflict (C5).
 *
 * Every function runs under the request's RLS transaction. `recordMovements`,
 * `getLevel` and the serial helpers are the module's public surface that sales
 * (T23), transfers (T19) and GRN (T33) build on.
 */

const QTY_PER_UNIT = 1000; // one whole unit = 1000 milli

function asDbError(err: unknown): never {
  const e = err as { code?: string };
  if (e?.code === "23505") {
    throw new ConflictError("A record with these unique values already exists.", "duplicate");
  }
  if (e?.code === "23503") {
    throw new BadRequestError("A referenced record does not exist for this tenant.");
  }
  if (e?.code === "23514") {
    throw new BadRequestError("The movement violates a check constraint (e.g. zero quantity).");
  }
  throw err;
}

const numQty = (v: unknown): number => Math.round(Number(v)); // numeric(14,3) milli → integer
const numMinor = (v: unknown): number => Number(v);
const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);
const isoReq = (v: unknown): string => new Date(v as string).toISOString();
const dateStr = (v: unknown): string | null => (v ? String(v) : null);

// =====================================================================
// Movement engine + levels
// =====================================================================

export interface MovementInput {
  variantId: string;
  locationId: string;
  /** Signed quantity in milli units (positive adds, negative removes). */
  qtyMilli: number;
  reason: StockMovement["reason"];
  /** Receipt cost (minor) — present marks this a cost-bearing receipt (updates WAC). */
  unitCostMinor?: number | null;
  currency?: string;
  serialId?: string | null;
  batchId?: string | null;
  refType?: string | null;
  refId?: string | null;
  reversesId?: string | null;
  note?: string | null;
}

interface LevelState {
  qtyMilli: number;
  avgCostMinor: number;
}

/**
 * Atomically apply one movement's delta to the level and compute the new
 * weighted-average cost. A cost-bearing receipt (`isReceipt`) rolls `recvCost`
 * into the average; everything else leaves the average untouched. The upsert
 * holds the level row lock for the DO UPDATE, serialising concurrent writers.
 */
async function upsertLevel(
  tx: TenantTx,
  variantId: string,
  locationId: string,
  dQtyMilli: number,
  isReceipt: boolean,
  recvCostMinor: number,
  currency: string,
): Promise<LevelState> {
  const initCost = isReceipt && dQtyMilli > 0 ? recvCostMinor : 0;
  const rows = (await tx`
    insert into stock_levels (tenant_id, variant_id, location_id, qty_milli, avg_cost_minor, currency)
    values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${variantId}, ${locationId}, ${dQtyMilli}, ${initCost}, ${currency}
    )
    on conflict (tenant_id, variant_id, location_id) do update set
      qty_milli = stock_levels.qty_milli + ${dQtyMilli},
      avg_cost_minor = case
        when ${isReceipt} and (stock_levels.qty_milli + ${dQtyMilli}) > 0 then
          round(
            (stock_levels.qty_milli * stock_levels.avg_cost_minor + (${dQtyMilli})::numeric * ${recvCostMinor})
            / (stock_levels.qty_milli + ${dQtyMilli})
          )::bigint
        else stock_levels.avg_cost_minor end,
      updated_at = now()
    returning qty_milli, avg_cost_minor
  `) as unknown as { qty_milli: string; avg_cost_minor: string }[];
  const r = rows[0] as { qty_milli: string; avg_cost_minor: string };
  return { qtyMilli: numQty(r.qty_milli), avgCostMinor: numMinor(r.avg_cost_minor) };
}

/**
 * Record one or more stock movements and maintain the derived levels in the same
 * transaction. The public engine sales/transfers/GRN call. Each movement's
 * stamped `unit_cost_minor` is the receipt cost for a cost-bearing receipt, or
 * the post-update weighted-average snapshot for an outbound movement (for
 * margin). Returns the inserted movements and the resulting level per key.
 */
export async function recordMovements(
  ctx: RouteContext,
  inputs: readonly MovementInput[],
): Promise<{ movements: StockMovement[]; levels: Map<string, LevelState> }> {
  const movements: StockMovement[] = [];
  const levels = new Map<string, LevelState>();
  try {
    for (const m of inputs) {
      const currency = m.currency ?? "LKR";
      const isReceipt = m.qtyMilli > 0 && m.unitCostMinor !== null && m.unitCostMinor !== undefined;
      const recvCost = m.unitCostMinor ?? 0;
      const level = await upsertLevel(
        ctx.tx,
        m.variantId,
        m.locationId,
        m.qtyMilli,
        isReceipt,
        recvCost,
        currency,
      );
      levels.set(`${m.variantId}:${m.locationId}`, level);
      // Stamp the movement's cost: receipt cost on the way in, avg-cost snapshot
      // on the way out (the average does not change on an outbound movement).
      const stampCost = isReceipt ? recvCost : level.avgCostMinor;
      const rows = (await ctx.tx`
        insert into stock_movements (
          tenant_id, variant_id, location_id, batch_id, serial_id, qty_milli,
          unit_cost_minor, currency, reason, ref_type, ref_id, reverses_id, note
        ) values (
          nullif(current_setting('app.tenant_id', true), '')::uuid,
          ${m.variantId}, ${m.locationId}, ${m.batchId ?? null}, ${m.serialId ?? null},
          ${m.qtyMilli}, ${stampCost}, ${currency}, ${m.reason},
          ${m.refType ?? null}, ${m.refId ?? null}, ${m.reversesId ?? null}, ${m.note ?? null}
        )
        returning id, variant_id, location_id, batch_id, serial_id, qty_milli,
                  unit_cost_minor, currency, reason, ref_type, ref_id, reverses_id,
                  occurred_at, note
      `) as unknown as MovementRow[];
      movements.push(toMovement(rows[0] as MovementRow));
    }
  } catch (err) {
    asDbError(err);
  }
  return { movements, levels };
}

type MovementRow = {
  id: string;
  variant_id: string;
  location_id: string;
  batch_id: string | null;
  serial_id: string | null;
  qty_milli: string;
  unit_cost_minor: string | null;
  currency: string;
  reason: StockMovement["reason"];
  ref_type: string | null;
  ref_id: string | null;
  reverses_id: string | null;
  occurred_at: string;
  note: string | null;
};
const toMovement = (r: MovementRow): StockMovement => ({
  id: r.id,
  variantId: r.variant_id,
  locationId: r.location_id,
  batchId: r.batch_id,
  serialId: r.serial_id,
  qtyMilli: numQty(r.qty_milli),
  unitCostMinor: r.unit_cost_minor === null ? null : numMinor(r.unit_cost_minor),
  currency: r.currency,
  reason: r.reason,
  refType: r.ref_type,
  refId: r.ref_id,
  reversesId: r.reverses_id,
  occurredAt: isoReq(r.occurred_at),
  note: r.note,
});

type LevelRow = {
  variant_id: string;
  location_id: string;
  qty_milli: string;
  avg_cost_minor: string;
  currency: string;
  reorder_point_milli: string | null;
  reorder_qty_milli: string | null;
};
const toLevel = (r: LevelRow): StockLevel => {
  const qty = numQty(r.qty_milli);
  const reorder = r.reorder_point_milli === null ? null : numQty(r.reorder_point_milli);
  return {
    variantId: r.variant_id,
    locationId: r.location_id,
    qtyMilli: qty,
    avgCostMinor: numMinor(r.avg_cost_minor),
    currency: r.currency,
    reorderPointMilli: reorder,
    reorderQtyMilli: r.reorder_qty_milli === null ? null : numQty(r.reorder_qty_milli),
    lowStock: reorder !== null && qty <= reorder,
  };
};

export async function getLevel(
  ctx: RouteContext,
  variantId: string,
  locationId: string,
): Promise<StockLevel | null> {
  const rows = (await ctx.tx`
    select variant_id, location_id, qty_milli, avg_cost_minor, currency,
           reorder_point_milli, reorder_qty_milli
    from stock_levels where variant_id = ${variantId} and location_id = ${locationId}
  `) as unknown as LevelRow[];
  return rows[0] ? toLevel(rows[0]) : null;
}

export async function listLevels(
  ctx: RouteContext,
  q: ListStockLevelsQuery,
): Promise<StockLevel[]> {
  const limit = q.limit ?? 200;
  const offset = q.offset ?? 0;
  const rows = (await ctx.tx`
    select variant_id, location_id, qty_milli, avg_cost_minor, currency,
           reorder_point_milli, reorder_qty_milli
    from stock_levels
    where location_id = ${q.locationId}
      ${q.variantId ? ctx.tx`and variant_id = ${q.variantId}` : ctx.tx``}
      ${q.lowStock ? ctx.tx`and reorder_point_milli is not null and qty_milli <= reorder_point_milli` : ctx.tx``}
      ${q.negative ? ctx.tx`and qty_milli < 0` : ctx.tx``}
    order by variant_id asc
    limit ${limit} offset ${offset}
  `) as unknown as LevelRow[];
  return rows.map(toLevel);
}

export async function setReorder(ctx: RouteContext, body: SetReorder): Promise<StockLevel> {
  try {
    const rows = (await ctx.tx`
      insert into stock_levels (tenant_id, variant_id, location_id, reorder_point_milli, reorder_qty_milli)
      values (
        nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${body.variantId}, ${body.locationId}, ${body.reorderPointMilli}, ${body.reorderQtyMilli}
      )
      on conflict (tenant_id, variant_id, location_id) do update set
        reorder_point_milli = ${body.reorderPointMilli},
        reorder_qty_milli = ${body.reorderQtyMilli},
        updated_at = now()
      returning variant_id, location_id, qty_milli, avg_cost_minor, currency,
                reorder_point_milli, reorder_qty_milli
    `) as unknown as LevelRow[];
    return toLevel(rows[0] as LevelRow);
  } catch (err) {
    asDbError(err);
  }
}

export async function listMovements(
  ctx: RouteContext,
  q: ListMovementsQuery,
): Promise<StockMovement[]> {
  const limit = q.limit ?? 100;
  const offset = q.offset ?? 0;
  const rows = (await ctx.tx`
    select id, variant_id, location_id, batch_id, serial_id, qty_milli, unit_cost_minor,
           currency, reason, ref_type, ref_id, reverses_id, occurred_at, note
    from stock_movements
    where true
      ${q.variantId ? ctx.tx`and variant_id = ${q.variantId}` : ctx.tx``}
      ${q.locationId ? ctx.tx`and location_id = ${q.locationId}` : ctx.tx``}
    order by occurred_at desc, row_version desc
    limit ${limit} offset ${offset}
  `) as unknown as MovementRow[];
  return rows.map(toMovement);
}

// =====================================================================
// Oversell / inventory settings
// =====================================================================

export async function getInventorySettings(ctx: RouteContext): Promise<InventorySettings> {
  const rows = (await ctx.tx`
    select oversell_policy from inventory_settings limit 1
  `) as unknown as { oversell_policy: "allow" | "warn" }[];
  if (rows[0]) return { oversellPolicy: rows[0].oversell_policy };
  const created = (await ctx.tx`
    insert into inventory_settings (tenant_id)
    values (nullif(current_setting('app.tenant_id', true), '')::uuid)
    on conflict (tenant_id) do update set updated_at = now()
    returning oversell_policy
  `) as unknown as { oversell_policy: "allow" | "warn" }[];
  return { oversellPolicy: (created[0] as { oversell_policy: "allow" | "warn" }).oversell_policy };
}

export async function updateInventorySettings(
  ctx: RouteContext,
  body: UpdateInventorySettings,
): Promise<InventorySettings> {
  const current = await getInventorySettings(ctx);
  const next = body.oversellPolicy ?? current.oversellPolicy;
  const rows = (await ctx.tx`
    update inventory_settings set oversell_policy = ${next}, updated_at = now()
    where tenant_id = nullif(current_setting('app.tenant_id', true), '')::uuid
    returning oversell_policy
  `) as unknown as { oversell_policy: "allow" | "warn" }[];
  return { oversellPolicy: (rows[0] as { oversell_policy: "allow" | "warn" }).oversell_policy };
}

// =====================================================================
// Adjustments (reason + permission + audit)
// =====================================================================

export async function createAdjustment(
  ctx: RouteContext,
  body: CreateAdjustment,
): Promise<AdjustmentResponse> {
  const settings = await getInventorySettings(ctx);
  // Oversell policy: 'warn' blocks going negative; 'allow' permits and flags.
  let oversold = false;
  if (body.qtyMilli < 0) {
    // Lock the level row (FOR UPDATE) before deciding, so a concurrent negative
    // adjustment on the same key cannot slip past the 'warn' guard between the
    // read and the write — the lock is held until this transaction commits,
    // serialising with the upsert in recordMovements below. (If no level row
    // exists yet, there is nothing to lock; `after` is then negative and both
    // racers are blocked under 'warn' anyway.)
    const locked = (await ctx.tx`
      select qty_milli from stock_levels
      where variant_id = ${body.variantId} and location_id = ${body.locationId}
      for update
    `) as unknown as { qty_milli: string }[];
    const current = locked[0] ? numQty(locked[0].qty_milli) : 0;
    const after = current + body.qtyMilli;
    if (after < 0) {
      if (settings.oversellPolicy === "warn") {
        throw new ConflictError(
          "This adjustment would take stock negative; the oversell policy is 'warn'.",
          "would-oversell",
        );
      }
      oversold = true;
    }
  }
  const { movements } = await recordMovements(ctx, [
    {
      variantId: body.variantId,
      locationId: body.locationId,
      qtyMilli: body.qtyMilli,
      reason: body.reason,
      unitCostMinor: body.unitCostMinor ?? null,
      note: body.note ?? null,
    },
  ]);
  const movement = movements[0] as StockMovement;
  const level = await getLevel(ctx, body.variantId, body.locationId);
  await record(ctx.tx, ctx.tenantId, {
    action: "inventory.adjustment",
    entityType: "stock_movement",
    entityId: movement.id,
    actorUserId: ctx.userId ?? null,
    reason: body.reason,
    afterSummary: {
      variantId: body.variantId,
      locationId: body.locationId,
      qtyMilli: body.qtyMilli,
      oversold,
    },
  });
  return { movement, level: level as StockLevel, oversold };
}

// =====================================================================
// Level verification (nightly drift)
// =====================================================================

/**
 * Recompute every level from the ledger and return the keys whose stored
 * quantity differs from the ledger sum. Pure read; callers (the route and the
 * nightly worker job) decide what to do with the drift (alert / audit).
 */
export async function verifyStockLevels(
  tx: TenantTx,
): Promise<{ checked: number; drift: LevelDrift[] }> {
  const rows = (await tx`
    with ledger as (
      select variant_id, location_id, sum(qty_milli) as qty
      from stock_movements group by variant_id, location_id
    )
    select coalesce(l.variant_id, s.variant_id) as variant_id,
           coalesce(l.location_id, s.location_id) as location_id,
           coalesce(s.qty_milli, 0) as stored,
           coalesce(l.qty, 0) as ledger
    from ledger l
    full outer join stock_levels s
      on s.variant_id = l.variant_id and s.location_id = l.location_id
    where coalesce(s.qty_milli, 0) <> coalesce(l.qty, 0)
  `) as unknown as {
    variant_id: string;
    location_id: string;
    stored: string;
    ledger: string;
  }[];
  const countRows = (await tx`
    select count(*)::int as n from stock_levels
  `) as unknown as { n: number }[];
  return {
    checked: countRows[0]?.n ?? 0,
    drift: rows.map((r) => ({
      variantId: r.variant_id,
      locationId: r.location_id,
      storedQtyMilli: numQty(r.stored),
      ledgerQtyMilli: numQty(r.ledger),
    })),
  };
}

// =====================================================================
// Serials / IMEI
// =====================================================================

type SerialRow = {
  id: string;
  variant_id: string;
  serial_no: string;
  serial_type: Serial["serialType"];
  status: Serial["status"];
  location_id: string | null;
  sale_ref_id: string | null;
  customer_ref_id: string | null;
  warranty_start: string | null;
  warranty_end: string | null;
};
const toSerial = (r: SerialRow): Serial => ({
  id: r.id,
  variantId: r.variant_id,
  serialNo: r.serial_no,
  serialType: r.serial_type,
  status: r.status,
  locationId: r.location_id,
  saleRefId: r.sale_ref_id,
  customerRefId: r.customer_ref_id,
  warrantyStart: dateStr(r.warranty_start),
  warrantyEnd: dateStr(r.warranty_end),
});

async function assertSerialsEnabled(ctx: RouteContext): Promise<void> {
  if (!(await isModuleEnabled(ctx.tx, ctx.tenantId, "serials-warranty"))) {
    throw new BadRequestError("The 'serials-warranty' module is not enabled for this tenant.");
  }
}

export async function registerSerial(ctx: RouteContext, body: RegisterSerial): Promise<Serial> {
  await assertSerialsEnabled(ctx);
  const type = body.serialType ?? "serial";
  const v = validateSerial(type, body.serialNo);
  if (!v.ok) {
    throw new BadRequestError(
      v.reason === "imei-format"
        ? "The IMEI must be 15 digits with a valid Luhn check digit."
        : "The serial number must not be empty.",
    );
  }
  const serialNo = body.serialNo.trim();
  try {
    const rows = (await ctx.tx`
      insert into serials (tenant_id, variant_id, serial_no, serial_type, status, location_id)
      values (
        nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${body.variantId}, ${serialNo}, ${type}, 'in_stock', ${body.locationId}
      )
      returning id, variant_id, serial_no, serial_type, status, location_id, sale_ref_id, customer_ref_id, warranty_start, warranty_end
    `) as unknown as SerialRow[];
    const serial = toSerial(rows[0] as SerialRow);
    await addSerialEvent(
      ctx,
      serial.id,
      null,
      "in_stock",
      body.locationId,
      "register",
      null,
      body.note ?? null,
    );
    // Receiving the unit adds one to stock (reason 'opening' for an initial load).
    await recordMovements(ctx, [
      {
        variantId: body.variantId,
        locationId: body.locationId,
        qtyMilli: QTY_PER_UNIT,
        reason: "opening",
        unitCostMinor: body.unitCostMinor ?? null,
        serialId: serial.id,
        note: body.note ?? null,
      },
    ]);
    return serial;
  } catch (err) {
    asDbError(err);
  }
}

export async function listSerials(ctx: RouteContext, q: ListSerialsQuery): Promise<Serial[]> {
  const rows = (await ctx.tx`
    select id, variant_id, serial_no, serial_type, status, location_id, sale_ref_id, customer_ref_id, warranty_start, warranty_end from serials
    where true
      ${q.variantId ? ctx.tx`and variant_id = ${q.variantId}` : ctx.tx``}
      ${q.status ? ctx.tx`and status = ${q.status}` : ctx.tx``}
    order by serial_no asc
    limit ${q.limit ?? 200} offset ${q.offset ?? 0}
  `) as unknown as SerialRow[];
  return rows.map(toSerial);
}

async function loadSerial(ctx: RouteContext, id: string): Promise<SerialRow> {
  const rows = (await ctx.tx`
    select id, variant_id, serial_no, serial_type, status, location_id, sale_ref_id, customer_ref_id, warranty_start, warranty_end from serials where id = ${id}
  `) as unknown as SerialRow[];
  if (!rows[0]) throw new NotFoundError(`serial ${id} not found`);
  return rows[0];
}

async function addSerialEvent(
  ctx: RouteContext,
  serialId: string,
  from: Serial["status"] | null,
  to: Serial["status"],
  locationId: string | null,
  refType: string | null,
  refId: string | null,
  note: string | null,
): Promise<void> {
  await ctx.tx`
    insert into serial_events (tenant_id, serial_id, from_status, to_status, location_id, ref_type, ref_id, note)
    values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${serialId}, ${from}, ${to}, ${locationId}, ${refType}, ${refId}, ${note}
    )
  `;
}

export async function sellSerial(
  ctx: RouteContext,
  id: string,
  body: SellSerial,
): Promise<{ serial: Serial; conflictId: string | null }> {
  await assertSerialsEnabled(ctx);
  const row = await loadSerial(ctx, id);
  if (!canSellSerial(row.status)) {
    // Already sold (or otherwise unsellable). Online: reject. Offline sync replay
    // (simulated): queue a serial conflict instead (ADR-0007 C5).
    if (body.offlineConflict) {
      const conflictRows = (await ctx.tx`
        insert into serial_conflicts (tenant_id, serial_id, status, sale_ref_a, sale_ref_b)
        values (
          nullif(current_setting('app.tenant_id', true), '')::uuid,
          ${id}, 'open', ${row.sale_ref_id ?? null}, ${body.saleRefId ?? null}
        )
        returning id
      `) as unknown as { id: string }[];
      const conflictId = (conflictRows[0] as { id: string }).id;
      await record(ctx.tx, ctx.tenantId, {
        action: "inventory.serial.conflict_detected",
        entityType: "serial",
        entityId: id,
        actorUserId: ctx.userId ?? null,
        afterSummary: { serialNo: row.serial_no, conflictId },
      });
      return { serial: toSerial(row), conflictId };
    }
    throw new ConflictError(
      `Serial ${row.serial_no} is already ${row.status} and cannot be sold again.`,
      "serial-not-sellable",
    );
  }

  const start = body.warrantyStart ? new Date(body.warrantyStart) : new Date();
  const end =
    body.warrantyMonths && body.warrantyMonths > 0
      ? new Date(new Date(start).setMonth(start.getMonth() + body.warrantyMonths))
      : null;
  const startDate = start.toISOString().slice(0, 10);
  const endDate = end ? end.toISOString().slice(0, 10) : null;

  const rows = (await ctx.tx`
    update serials set
      status = 'sold',
      sale_ref_id = ${body.saleRefId ?? null},
      customer_ref_id = ${body.customerRefId ?? null},
      warranty_start = ${startDate},
      warranty_end = ${endDate},
      updated_at = now()
    where id = ${id}
    returning id, variant_id, serial_no, serial_type, status, location_id, sale_ref_id, customer_ref_id, warranty_start, warranty_end
  `) as unknown as SerialRow[];
  const serial = toSerial(rows[0] as SerialRow);
  await addSerialEvent(
    ctx,
    id,
    row.status,
    "sold",
    row.location_id,
    "sale",
    body.saleRefId ?? null,
    null,
  );
  if (row.location_id) {
    await recordMovements(ctx, [
      {
        variantId: row.variant_id,
        locationId: row.location_id,
        qtyMilli: -QTY_PER_UNIT,
        reason: "sale",
        serialId: id,
        refType: "sale",
        refId: body.saleRefId ?? null,
      },
    ]);
  }
  await record(ctx.tx, ctx.tenantId, {
    action: "inventory.serial.sold",
    entityType: "serial",
    entityId: id,
    actorUserId: ctx.userId ?? null,
    afterSummary: { serialNo: serial.serialNo, saleRefId: serial.saleRefId },
  });
  return { serial, conflictId: null };
}

export async function serialHistory(
  ctx: RouteContext,
  id: string,
): Promise<{ serial: Serial; events: SerialEvent[] }> {
  const row = await loadSerial(ctx, id);
  const events = (await ctx.tx`
    select id, serial_id, from_status, to_status, location_id, ref_type, ref_id, occurred_at, note
    from serial_events where serial_id = ${id} order by occurred_at asc, row_version asc
  `) as unknown as {
    id: string;
    serial_id: string;
    from_status: Serial["status"] | null;
    to_status: Serial["status"];
    location_id: string | null;
    ref_type: string | null;
    ref_id: string | null;
    occurred_at: string;
    note: string | null;
  }[];
  return {
    serial: toSerial(row),
    events: events.map((e) => ({
      id: e.id,
      serialId: e.serial_id,
      fromStatus: e.from_status,
      toStatus: e.to_status,
      locationId: e.location_id,
      refType: e.ref_type,
      refId: e.ref_id,
      occurredAt: isoReq(e.occurred_at),
      note: e.note,
    })),
  };
}

export async function warrantyLookup(ctx: RouteContext, serialNo: string): Promise<WarrantyLookup> {
  const rows = (await ctx.tx`
    select id, variant_id, serial_no, serial_type, status, location_id, sale_ref_id, customer_ref_id, warranty_start, warranty_end from serials where serial_no = ${serialNo}
  `) as unknown as SerialRow[];
  if (!rows[0]) throw new NotFoundError(`serial ${serialNo} not found`);
  const s = toSerial(rows[0]);
  const underWarranty = s.warrantyEnd !== null && new Date(s.warrantyEnd) >= new Date();
  return {
    serialNo: s.serialNo,
    variantId: s.variantId,
    status: s.status,
    saleRefId: s.saleRefId,
    customerRefId: s.customerRefId,
    warrantyStart: s.warrantyStart,
    warrantyEnd: s.warrantyEnd,
    underWarranty,
  };
}

// =====================================================================
// Serial conflict queue (ADR-0007 C5)
// =====================================================================

type ConflictRow = {
  id: string;
  serial_id: string;
  serial_no: string;
  status: "open" | "resolved";
  resolution: "swap_serial" | "reverse_one" | "dismissed" | null;
  sale_ref_a: string | null;
  sale_ref_b: string | null;
  detected_at: string;
  resolved_at: string | null;
  note: string | null;
};
const toConflict = (r: ConflictRow): SerialConflict => ({
  id: r.id,
  serialId: r.serial_id,
  serialNo: r.serial_no,
  status: r.status,
  resolution: r.resolution,
  saleRefA: r.sale_ref_a,
  saleRefB: r.sale_ref_b,
  detectedAt: isoReq(r.detected_at),
  resolvedAt: iso(r.resolved_at),
  note: r.note,
});

export async function listSerialConflicts(
  ctx: RouteContext,
  openOnly = true,
): Promise<SerialConflict[]> {
  const rows = (await ctx.tx`
    select c.id, c.serial_id, s.serial_no, c.status, c.resolution, c.sale_ref_a, c.sale_ref_b,
           c.detected_at, c.resolved_at, c.note
    from serial_conflicts c join serials s on s.id = c.serial_id
    where true ${openOnly ? ctx.tx`and c.status = 'open'` : ctx.tx``}
    order by c.detected_at desc
  `) as unknown as ConflictRow[];
  return rows.map(toConflict);
}

export async function resolveSerialConflict(
  ctx: RouteContext,
  id: string,
  body: ResolveSerialConflict,
): Promise<SerialConflict> {
  const rows = (await ctx.tx`
    update serial_conflicts set
      status = 'resolved', resolution = ${body.resolution},
      resolved_at = now(), resolved_by = ${ctx.userId ?? null}, note = ${body.note ?? null},
      updated_at = now()
    where id = ${id} and status = 'open'
    returning id
  `) as unknown as { id: string }[];
  if (!rows[0]) throw new NotFoundError(`open serial conflict ${id} not found`);
  await record(ctx.tx, ctx.tenantId, {
    action: "inventory.serial.conflict_resolved",
    entityType: "serial_conflict",
    entityId: id,
    actorUserId: ctx.userId ?? null,
    reason: body.resolution,
    afterSummary: { resolution: body.resolution },
  });
  const full = (await ctx.tx`
    select c.id, c.serial_id, s.serial_no, c.status, c.resolution, c.sale_ref_a, c.sale_ref_b,
           c.detected_at, c.resolved_at, c.note
    from serial_conflicts c join serials s on s.id = c.serial_id
    where c.id = ${id}
  `) as unknown as ConflictRow[];
  return toConflict(full[0] as ConflictRow);
}
