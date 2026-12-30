import type {
  AdjustStockBody,
  LowStockItem,
  Movement,
  MovementInput,
  ReorderPoint,
  SetReorderPointBody,
  StockLevel,
  VariantCost,
} from "@comdigit/contracts";
import { evaluateOversell, isReceiptReason, weightedAverageCost } from "@comdigit/core";
import { BadRequestError } from "../../errors.js";
import { permittedLocations } from "../../location-scope.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record as auditRecord } from "../audit/index.js";
import { assertNoExpiredOutbound } from "./batches.js";

/**
 * The `inventory` module service (T17) — the public surface for the stock ledger
 * and its derived state. The ledger (`stock_movements`) is append-only; the
 * level (`stock_levels`), weighted-average cost (`variant_costs`) and the
 * cost-weight on-hand are maintained in the **same transaction** as each
 * movement, so a level can never drift from the ledger within a request. Cost and
 * oversell arithmetic come from `@comdigit/core` so a terminal computes them
 * identically offline. Serials/warranty/conflicts live in `./serials.js`.
 *
 * `inventory` is an always-on spine module, so there is no licence gate on stock;
 * reads need `inventory.read`, writes `inventory.manage` (the guard enforces).
 */

// --- Row types & mappers ---------------------------------------------------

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
const toMovement = (r: MovementRow): Movement => ({
  id: r.id,
  variantId: r.variant_id,
  locationId: r.location_id,
  batchId: r.batch_id,
  serialId: r.serial_id,
  // qty_milli is read as an exact integer of thousandths (see the SQL).
  qtyMilli: Number(r.qty_milli),
  unitCostMinor: r.unit_cost_minor === null ? null : Number(r.unit_cost_minor),
  currency: r.currency,
  reason: r.reason,
  refType: r.ref_type,
  refId: r.ref_id,
  note: r.note,
  occurredAt: new Date(r.occurred_at).toISOString(),
});

/** Map a Postgres FK violation (unknown variant/location for the tenant) to 400. */
function asDbError(err: unknown): never {
  const e = err as { code?: string };
  if (e?.code === "23503") {
    throw new BadRequestError("A referenced variant or location does not exist for this tenant.");
  }
  throw err;
}

// --- recordMovements -------------------------------------------------------

export interface MovementResult {
  movementId: string;
  variantId: string;
  locationId: string;
  resultingQtyMilli: number;
  negative: boolean;
  flagged: boolean;
}

/**
 * Apply a batch of stock movements inside the caller's tenant transaction. For
 * each movement, in one transaction: insert the ledger row, upsert the level
 * (`qty += delta`, a row lock that serialises concurrent sales of one variant so
 * no update is lost), maintain the cost-weight on-hand, and — for a receipt with
 * a unit cost — recompute the weighted-average cost from the on-hand *before* the
 * receipt. A sale with no explicit cost takes the current average as its cost
 * snapshot (for margin). Returns the resulting level and oversell flags per line.
 *
 * This is the function sales (T23), GRN (T33) and transfers (T19) call; it does
 * not open its own transaction, so those commands commit the sale and its stock
 * effects atomically.
 */
export async function recordMovements(
  ctx: RouteContext,
  movements: readonly MovementInput[],
): Promise<MovementResult[]> {
  const results: MovementResult[] = [];
  // Expired-batch block (T18, PH-4): refuse the whole batch of movements before
  // writing anything if any outbound line draws from an expired batch under a
  // blocking policy. Adjustments/write-offs of expired stock are unaffected.
  await assertNoExpiredOutbound(ctx, movements);
  try {
    for (const m of movements) {
      const deltaMilli = m.qtyMilli;

      // Upsert the derived level; the returned value is the on-hand after this
      // movement, read as an exact integer of thousandths.
      const levelRows = (await ctx.tx`
        insert into stock_levels (tenant_id, variant_id, location_id, qty_milli)
        values (nullif(current_setting('app.tenant_id', true), '')::uuid,
          ${m.variantId}, ${m.locationId}, ${deltaMilli}::numeric / 1000)
        on conflict (tenant_id, variant_id, location_id) do update
          set qty_milli = stock_levels.qty_milli + excluded.qty_milli, updated_at = now()
        returning (qty_milli * 1000)::bigint as qty_milli
      `) as unknown as { qty_milli: string }[];
      const resulting = Number(levelRows[0]?.qty_milli ?? 0);

      // Cost: a receipt with a known unit cost updates the weighted average
      // (weight = on-hand before the receipt). A sale snapshots the current
      // average. Everything else leaves the average alone but keeps the
      // cost-weight on-hand in step with the level.
      let unitCostMinor: number | null = m.unitCostMinor ?? null;
      const currency = m.currency ?? "LKR";

      const costRows = (await ctx.tx`
        select avg_cost_minor from variant_costs
        where variant_id = ${m.variantId} and location_id = ${m.locationId}
      `) as unknown as { avg_cost_minor: string }[];
      const prevAvg = BigInt(costRows[0]?.avg_cost_minor ?? "0");

      if (isReceiptReason(m.reason) && m.unitCostMinor != null) {
        const prevOnHandMilli = BigInt(resulting) - BigInt(deltaMilli);
        const newAvg = weightedAverageCost(
          { onHandMilli: prevOnHandMilli, avgCostMinor: prevAvg },
          { qtyMilli: BigInt(deltaMilli), unitCostMinor: BigInt(m.unitCostMinor) },
        );
        await ctx.tx`
          insert into variant_costs (tenant_id, variant_id, location_id, avg_cost_minor, currency, on_hand_qty_milli)
          values (nullif(current_setting('app.tenant_id', true), '')::uuid,
            ${m.variantId}, ${m.locationId}, ${newAvg.toString()}, ${currency}, ${resulting}::numeric / 1000)
          on conflict (tenant_id, variant_id, location_id) do update
            set avg_cost_minor = ${newAvg.toString()}, currency = excluded.currency,
                on_hand_qty_milli = excluded.on_hand_qty_milli, updated_at = now()
        `;
      } else {
        if (m.reason === "sale" && unitCostMinor == null) unitCostMinor = Number(prevAvg);
        await ctx.tx`
          insert into variant_costs (tenant_id, variant_id, location_id, on_hand_qty_milli)
          values (nullif(current_setting('app.tenant_id', true), '')::uuid,
            ${m.variantId}, ${m.locationId}, ${resulting}::numeric / 1000)
          on conflict (tenant_id, variant_id, location_id) do update
            set on_hand_qty_milli = excluded.on_hand_qty_milli, updated_at = now()
        `;
      }

      const { negative, flagged } = evaluateOversell(
        BigInt(resulting) - BigInt(deltaMilli),
        BigInt(deltaMilli),
        "allow",
      );

      const movementRows = (await ctx.tx`
        insert into stock_movements (tenant_id, variant_id, location_id, batch_id, serial_id,
          qty_milli, unit_cost_minor, currency, reason, ref_type, ref_id, note)
        values (nullif(current_setting('app.tenant_id', true), '')::uuid,
          ${m.variantId}, ${m.locationId}, ${m.batchId ?? null}, ${m.serialId ?? null},
          ${deltaMilli}::numeric / 1000, ${unitCostMinor}, ${currency}, ${m.reason},
          ${m.refType ?? null}, ${m.refId ?? null}, ${m.note ?? null})
        returning id
      `) as unknown as { id: string }[];

      results.push({
        movementId: movementRows[0]?.id as string,
        variantId: m.variantId,
        locationId: m.locationId,
        resultingQtyMilli: resulting,
        negative,
        flagged,
      });
    }
  } catch (err) {
    asDbError(err);
  }
  return results;
}

// --- Levels ----------------------------------------------------------------

type LevelRow = { variant_id: string; location_id: string; qty_milli: string };
const toLevel = (r: LevelRow): StockLevel => ({
  variantId: r.variant_id,
  locationId: r.location_id,
  qtyMilli: Number(r.qty_milli),
});

/** One variant's level at one location (0 when there is no row yet). */
export async function getLevel(
  ctx: RouteContext,
  variantId: string,
  locationId: string,
): Promise<StockLevel> {
  const rows = (await ctx.tx`
    select variant_id, location_id, (qty_milli * 1000)::bigint as qty_milli
    from stock_levels where variant_id = ${variantId} and location_id = ${locationId}
  `) as unknown as LevelRow[];
  return rows[0] ? toLevel(rows[0]) : { variantId, locationId, qtyMilli: 0 };
}

export interface ListLevelsArgs {
  locationId?: string | undefined;
  variantId?: string | undefined;
  limit: number;
  offset: number;
}
export async function listLevels(
  ctx: RouteContext,
  args: ListLevelsArgs,
): Promise<{ levels: StockLevel[]; total: number }> {
  const loc = args.locationId ?? null;
  const locs = permittedLocations(ctx);
  const variant = args.variantId ?? null;
  const totalRows = (await ctx.tx`
    select count(*)::int as n from stock_levels
    where (${loc}::uuid is null or location_id = ${loc})
      and (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
      and (${variant}::uuid is null or variant_id = ${variant})
  `) as unknown as { n: number }[];
  const rows = (await ctx.tx`
    select variant_id, location_id, (qty_milli * 1000)::bigint as qty_milli
    from stock_levels
    where (${loc}::uuid is null or location_id = ${loc})
      and (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
      and (${variant}::uuid is null or variant_id = ${variant})
    order by variant_id asc
    limit ${args.limit} offset ${args.offset}
  `) as unknown as LevelRow[];
  return { levels: rows.map(toLevel), total: totalRows[0]?.n ?? 0 };
}

export interface ListMovementsArgs {
  variantId?: string | undefined;
  locationId?: string | undefined;
  limit: number;
  offset: number;
}
/** The movement history, most recent first, optionally by variant and/or location. */
export async function listMovements(
  ctx: RouteContext,
  args: ListMovementsArgs,
): Promise<{ movements: Movement[]; total: number }> {
  const variant = args.variantId ?? null;
  const loc = args.locationId ?? null;
  const locs = permittedLocations(ctx);
  const totalRows = (await ctx.tx`
    select count(*)::int as n from stock_movements
    where (${variant}::uuid is null or variant_id = ${variant})
      and (${loc}::uuid is null or location_id = ${loc})
      and (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
  `) as unknown as { n: number }[];
  const rows = (await ctx.tx`
    select id, variant_id, location_id, batch_id, serial_id,
      (qty_milli * 1000)::bigint as qty_milli, unit_cost_minor, currency, reason,
      ref_type, ref_id, note, occurred_at
    from stock_movements
    where (${variant}::uuid is null or variant_id = ${variant})
      and (${loc}::uuid is null or location_id = ${loc})
      and (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
    order by occurred_at desc, id desc
    limit ${args.limit} offset ${args.offset}
  `) as unknown as MovementRow[];
  return { movements: rows.map(toMovement), total: totalRows[0]?.n ?? 0 };
}

/** Oversold positions (negative on-hand) for the negative-stock report (C1). */
export async function negativeStock(ctx: RouteContext): Promise<StockLevel[]> {
  const locs = permittedLocations(ctx);
  const rows = (await ctx.tx`
    select variant_id, location_id, (qty_milli * 1000)::bigint as qty_milli
    from stock_levels
    where qty_milli < 0 and (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
    order by qty_milli asc limit 1000
  `) as unknown as LevelRow[];
  return rows.map(toLevel);
}

// --- Adjustments (audited) -------------------------------------------------

/**
 * Adjust a variant's level at a location by a signed delta, recording a ledger
 * movement and an audit entry (a reason is required and the action is sensitive —
 * security.md). Returns the resulting level and the movement.
 */
export async function adjustStock(
  ctx: RouteContext,
  body: AdjustStockBody,
): Promise<{ level: StockLevel; movement: Movement }> {
  if (body.qtyMilli === 0) throw new BadRequestError("Adjustment quantity must not be zero.");
  const [result] = await recordMovements(ctx, [
    {
      variantId: body.variantId,
      locationId: body.locationId,
      qtyMilli: body.qtyMilli,
      reason: body.reason,
      refType: "adjustment",
      note: body.note ?? undefined,
    },
  ]);
  if (!result) throw new BadRequestError("Adjustment was not applied.");

  await auditRecord(ctx.tx, ctx.tenantId, {
    action: "inventory.adjust",
    entityType: "variant",
    entityId: body.variantId,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    reason: body.note ?? null,
    afterSummary: {
      locationId: body.locationId,
      deltaMilli: body.qtyMilli,
      reason: body.reason,
      resultingQtyMilli: result.resultingQtyMilli,
    },
  });

  const movementRows = (await ctx.tx`
    select id, variant_id, location_id, batch_id, serial_id,
      (qty_milli * 1000)::bigint as qty_milli, unit_cost_minor, currency, reason,
      ref_type, ref_id, note, occurred_at
    from stock_movements where id = ${result.movementId}
  `) as unknown as MovementRow[];
  return {
    level: {
      variantId: body.variantId,
      locationId: body.locationId,
      qtyMilli: result.resultingQtyMilli,
    },
    movement: toMovement(movementRows[0] as MovementRow),
  };
}

// --- Cost ------------------------------------------------------------------

export async function getCost(
  ctx: RouteContext,
  variantId: string,
  locationId: string,
): Promise<VariantCost> {
  const rows = (await ctx.tx`
    select variant_id, location_id, avg_cost_minor, currency,
      (on_hand_qty_milli * 1000)::bigint as on_hand_qty_milli
    from variant_costs where variant_id = ${variantId} and location_id = ${locationId}
  `) as unknown as {
    variant_id: string;
    location_id: string;
    avg_cost_minor: string;
    currency: string;
    on_hand_qty_milli: string;
  }[];
  const r = rows[0];
  if (!r) {
    return { variantId, locationId, avgCostMinor: 0, currency: "LKR", onHandQtyMilli: 0 };
  }
  return {
    variantId: r.variant_id,
    locationId: r.location_id,
    avgCostMinor: Number(r.avg_cost_minor),
    currency: r.currency,
    onHandQtyMilli: Number(r.on_hand_qty_milli),
  };
}

// --- Reorder points & low stock --------------------------------------------

export async function setReorderPoint(
  ctx: RouteContext,
  body: SetReorderPointBody,
): Promise<ReorderPoint> {
  try {
    const rows = (await ctx.tx`
      insert into reorder_points (tenant_id, variant_id, location_id, reorder_point_milli, reorder_qty_milli)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${body.variantId}, ${body.locationId},
        ${body.reorderPointMilli}::numeric / 1000, ${body.reorderQtyMilli}::numeric / 1000)
      on conflict (tenant_id, variant_id, location_id) do update
        set reorder_point_milli = excluded.reorder_point_milli,
            reorder_qty_milli = excluded.reorder_qty_milli, updated_at = now()
      returning variant_id, location_id,
        (reorder_point_milli * 1000)::bigint as reorder_point_milli,
        (reorder_qty_milli * 1000)::bigint as reorder_qty_milli
    `) as unknown as {
      variant_id: string;
      location_id: string;
      reorder_point_milli: string;
      reorder_qty_milli: string;
    }[];
    const r = rows[0] as (typeof rows)[number];
    return {
      variantId: r.variant_id,
      locationId: r.location_id,
      reorderPointMilli: Number(r.reorder_point_milli),
      reorderQtyMilli: Number(r.reorder_qty_milli),
    };
  } catch (err) {
    asDbError(err);
  }
}

/** Variants at or below their reorder point (optionally for one location). */
export async function lowStock(
  ctx: RouteContext,
  locationId?: string | undefined,
): Promise<LowStockItem[]> {
  const loc = locationId ?? null;
  const locs = permittedLocations(ctx);
  const rows = (await ctx.tx`
    select rp.variant_id, rp.location_id,
      (coalesce(sl.qty_milli, 0) * 1000)::bigint as qty_milli,
      (rp.reorder_point_milli * 1000)::bigint as reorder_point_milli,
      (rp.reorder_qty_milli * 1000)::bigint as reorder_qty_milli
    from reorder_points rp
    left join stock_levels sl
      on sl.variant_id = rp.variant_id and sl.location_id = rp.location_id
    where rp.reorder_point_milli > 0
      and coalesce(sl.qty_milli, 0) <= rp.reorder_point_milli
      and (${loc}::uuid is null or rp.location_id = ${loc})
      and (${locs}::uuid[] is null or rp.location_id = any(${locs}::uuid[]))
    order by qty_milli asc
    limit 1000
  `) as unknown as {
    variant_id: string;
    location_id: string;
    qty_milli: string;
    reorder_point_milli: string;
    reorder_qty_milli: string;
  }[];
  return rows.map((r) => ({
    variantId: r.variant_id,
    locationId: r.location_id,
    qtyMilli: Number(r.qty_milli),
    reorderPointMilli: Number(r.reorder_point_milli),
    reorderQtyMilli: Number(r.reorder_qty_milli),
  }));
}

// --- Level verification (nightly job surface) ------------------------------

export interface LevelDrift {
  variantId: string;
  locationId: string;
  levelQtyMilli: number;
  ledgerQtyMilli: number;
}

/**
 * Recompute every level from the ledger and report positions where the stored
 * level disagrees with the sum of its movements. The nightly worker job calls
 * this per tenant and raises a drift alert; a clean result is the invariant that
 * levels always equal the ledger sum (acceptance, also proven by the property
 * test). Read-only. `locs` limits it to some locations; the job checks them all.
 */
export async function verifyStockLevels(
  tx: RouteContext["tx"],
  locs: string[] | null = null,
): Promise<{ ok: boolean; checked: number; drift: LevelDrift[] }> {
  const rows = (await tx`
    with ledger as (
      select variant_id, location_id, coalesce(sum(qty_milli), 0) as qty_milli
      from stock_movements
      where (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
      group by variant_id, location_id
    ),
    levels as (
      select variant_id, location_id, qty_milli from stock_levels
      where (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
    ),
    merged as (
      select
        coalesce(l.variant_id, le.variant_id) as variant_id,
        coalesce(l.location_id, le.location_id) as location_id,
        coalesce(l.qty_milli, 0) as level_qty,
        coalesce(le.qty_milli, 0) as ledger_qty
      from levels l
      full outer join ledger le
        on le.variant_id = l.variant_id and le.location_id = l.location_id
    )
    select variant_id, location_id,
      (level_qty * 1000)::bigint as level_qty_milli,
      (ledger_qty * 1000)::bigint as ledger_qty_milli,
      (level_qty <> ledger_qty) as drifted
    from merged
  `) as unknown as {
    variant_id: string;
    location_id: string;
    level_qty_milli: string;
    ledger_qty_milli: string;
    drifted: boolean;
  }[];
  const drift = rows
    .filter((r) => r.drifted)
    .map((r) => ({
      variantId: r.variant_id,
      locationId: r.location_id,
      levelQtyMilli: Number(r.level_qty_milli),
      ledgerQtyMilli: Number(r.ledger_qty_milli),
    }));
  return { ok: drift.length === 0, checked: rows.length, drift };
}

// Re-export the batch surface (T18) so the routes call it as `svc.*`.
export {
  allocateFefoForVariant,
  batchStock,
  createBatch,
  getBatch,
  listBatches,
  recallTrace,
} from "./batches.js";

// Re-export the serial surface so the module's public entrypoint is one import.
export {
  createSerial,
  getSerialById,
  listSerialConflicts,
  listSerials,
  queueSerialConflict,
  resolveSerialConflict,
  sellSerial,
  serialHistory,
  setSerialStatus,
  warrantyLookup,
} from "./serials.js";
// The transfer (T19) and stock-take (T19) surfaces are NOT re-exported here:
// they depend on this file's ledger primitives (recordMovements/getCost), so
// re-exporting them would make ./service and those files mutually dependent.
// routes.ts and index.ts import them directly from ./transfers / ./stock-counts.
