import type {
  AllocateFefoResponse,
  Batch,
  BatchLocationStock,
  CreateBatchBody,
  RecallTraceResponse,
} from "@comdigit/contracts";
import { allocateFefo, type BatchStock } from "@comdigit/core";
import { ApiError, ConflictError, NotFoundError } from "../../errors.js";
import { permittedLocations } from "../../location-scope.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record as auditRecord } from "../audit/index.js";
import { isModuleEnabled, resolveSettings } from "../settings/index.js";

/**
 * Batches and expiry (T18) — the batch (lot) identity surface of the `inventory`
 * module plus FEFO allocation, the expired-stock block and recall traceability.
 * A batch is a licensed feature (`batches-expiry`), gated here as serials gate on
 * `serials-warranty`. Batch on-hand is derived from the append-only ledger (sum of
 * `stock_movements` carrying the `batch_id`), so there is no second source of truth
 * to drift. The allocation arithmetic is pure `@comdigit/core` (`allocateFefo`) so
 * a terminal and the server agree offline. regulatory.md PH-4/PH-5/PH-8.
 */

const BATCHES_MODULE = "batches-expiry";

class BatchesDisabledError extends ApiError {
  constructor() {
    super({
      status: 422,
      code: "module-feature-disabled",
      title: "Unprocessable Entity",
      detail: "Batches and expiry require the 'batches-expiry' module, which is not enabled.",
    });
  }
}

export class ExpiredBatchError extends ApiError {
  constructor(lotNo: string) {
    super({
      status: 422,
      code: "batch-expired",
      title: "Unprocessable Entity",
      detail: `Batch '${lotNo}' is expired and cannot be sold or transferred.`,
    });
  }
}

async function assertBatchesEnabled(ctx: RouteContext): Promise<void> {
  if (!(await isModuleEnabled(ctx.tx, ctx.tenantId, BATCHES_MODULE))) {
    throw new BatchesDisabledError();
  }
}

// --- Row mapping -----------------------------------------------------------

type BatchRow = {
  id: string;
  variant_id: string;
  lot_no: string;
  expiry_date: string | Date | null;
  manufacture_date: string | Date | null;
  mrp_override_minor: string | null;
  supplier_ref: string | null;
  note: string | null;
};
/** A `date` column is returned as a Date by postgres.js; render it as YYYY-MM-DD. */
const toDateString = (v: string | Date | null): string | null =>
  v == null ? null : v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);
const toBatch = (r: BatchRow): Batch => ({
  id: r.id,
  variantId: r.variant_id,
  lotNo: r.lot_no,
  expiryDate: toDateString(r.expiry_date),
  manufactureDate: toDateString(r.manufacture_date),
  mrpOverrideMinor: r.mrp_override_minor === null ? null : Number(r.mrp_override_minor),
  supplierRef: r.supplier_ref,
  note: r.note,
});

function asDbError(err: unknown): never {
  const e = err as { code?: string };
  if (e?.code === "23505")
    throw new ConflictError("That lot number already exists for this variant.", "lot-taken");
  if (e?.code === "23503")
    throw new ApiError({
      status: 400,
      code: "bad-request",
      title: "Bad Request",
      detail: "A referenced variant does not exist for this tenant.",
    });
  throw err;
}

// --- Tenant business date --------------------------------------------------

/**
 * Today as an ISO calendar day in the tenant timezone (default Asia/Colombo — the
 * expiry block is a business-date decision, data-model.md "display in tenant tz").
 * Wiring the configurable per-tenant timezone here is a follow-up.
 */
export async function tenantToday(ctx: RouteContext): Promise<string> {
  const rows = (await ctx.tx`
    select to_char((now() at time zone 'Asia/Colombo')::date, 'YYYY-MM-DD') as today
  `) as unknown as { today: string }[];
  return rows[0]?.today ?? new Date().toISOString().slice(0, 10);
}

/** Whether expired batches are blocked from sale/transfer: forced on for pharmacy. */
export async function resolveBlockExpired(ctx: RouteContext): Promise<boolean> {
  if (await isModuleEnabled(ctx.tx, ctx.tenantId, "pharmacy")) return true;
  const settings = (await resolveSettings(ctx, BATCHES_MODULE)) as { blockExpiredSale?: boolean };
  return settings.blockExpiredSale ?? true;
}

// --- CRUD ------------------------------------------------------------------

export async function createBatch(ctx: RouteContext, body: CreateBatchBody): Promise<Batch> {
  await assertBatchesEnabled(ctx);
  try {
    const rows = (await ctx.tx`
      insert into batches (tenant_id, variant_id, lot_no, expiry_date, manufacture_date,
        mrp_override_minor, supplier_ref, note)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${body.variantId}, ${body.lotNo}, ${body.expiryDate ?? null}, ${body.manufactureDate ?? null},
        ${body.mrpOverrideMinor ?? null}, ${body.supplierRef ?? null}, ${body.note ?? null})
      returning id, variant_id, lot_no, expiry_date, manufacture_date, mrp_override_minor,
        supplier_ref, note
    `) as unknown as BatchRow[];
    const batch = toBatch(rows[0] as BatchRow);
    await auditRecord(ctx.tx, ctx.tenantId, {
      action: "inventory.batch.create",
      entityType: "batch",
      entityId: batch.id,
      actorUserId: ctx.userId ?? null,
      impersonatorUserId: ctx.impersonatorUserId ?? null,
      afterSummary: {
        variantId: batch.variantId,
        lotNo: batch.lotNo,
        expiryDate: batch.expiryDate,
      },
    });
    return batch;
  } catch (err) {
    asDbError(err);
  }
}

export async function getBatch(ctx: RouteContext, id: string): Promise<Batch> {
  const rows = (await ctx.tx`
    select id, variant_id, lot_no, expiry_date, manufacture_date, mrp_override_minor,
      supplier_ref, note
    from batches where id = ${id}
  `) as unknown as BatchRow[];
  if (!rows[0]) throw new NotFoundError("Batch not found.");
  return toBatch(rows[0]);
}

export interface ListBatchesArgs {
  variantId?: string | undefined;
  expiringBefore?: string | undefined;
  activeAsOf?: string | undefined;
  limit: number;
  offset: number;
}
export async function listBatches(
  ctx: RouteContext,
  args: ListBatchesArgs,
): Promise<{ batches: Batch[]; total: number }> {
  const variant = args.variantId ?? null;
  const expiringBefore = args.expiringBefore ?? null;
  const activeAsOf = args.activeAsOf ?? null;
  const totalRows = (await ctx.tx`
    select count(*)::int as n from batches
    where (${variant}::uuid is null or variant_id = ${variant})
      and (${expiringBefore}::date is null or (expiry_date is not null and expiry_date <= ${expiringBefore}))
      and (${activeAsOf}::date is null or expiry_date is null or expiry_date >= ${activeAsOf})
  `) as unknown as { n: number }[];
  const rows = (await ctx.tx`
    select id, variant_id, lot_no, expiry_date, manufacture_date, mrp_override_minor,
      supplier_ref, note
    from batches
    where (${variant}::uuid is null or variant_id = ${variant})
      and (${expiringBefore}::date is null or (expiry_date is not null and expiry_date <= ${expiringBefore}))
      and (${activeAsOf}::date is null or expiry_date is null or expiry_date >= ${activeAsOf})
    order by expiry_date asc nulls last, lot_no asc
    limit ${args.limit} offset ${args.offset}
  `) as unknown as BatchRow[];
  return { batches: rows.map(toBatch), total: totalRows[0]?.n ?? 0 };
}

// --- Batch stock (derived from the ledger) ----------------------------------

/** On-hand per batch of a variant at a location, with expiry, for FEFO. */
export async function batchStock(
  ctx: RouteContext,
  variantId: string,
  locationId: string,
): Promise<BatchStock[]> {
  const rows = (await ctx.tx`
    select b.id as batch_id,
      to_char(b.expiry_date, 'YYYY-MM-DD') as expiry,
      (coalesce(sum(m.qty_milli), 0) * 1000)::bigint as available_milli
    from batches b
    left join stock_movements m
      on m.batch_id = b.id and m.location_id = ${locationId}
    where b.variant_id = ${variantId}
    group by b.id, b.expiry_date
    having coalesce(sum(m.qty_milli), 0) > 0
  `) as unknown as { batch_id: string; expiry: string | null; available_milli: string }[];
  return rows.map((r) => ({
    batchId: r.batch_id,
    expiry: r.expiry,
    availableMilli: BigInt(r.available_milli),
  }));
}

/** A FEFO allocation plan for issuing `qtyMilli` of a variant at a location (C6). */
export async function allocateFefoForVariant(
  ctx: RouteContext,
  variantId: string,
  locationId: string,
  qtyMilli: number,
): Promise<AllocateFefoResponse> {
  const [stock, asOf, blockExpired] = await Promise.all([
    batchStock(ctx, variantId, locationId),
    tenantToday(ctx),
    resolveBlockExpired(ctx),
  ]);
  const expiryById = new Map(stock.map((s) => [s.batchId, s.expiry]));
  const result = allocateFefo(stock, BigInt(qtyMilli), { asOf, blockExpired });
  return {
    lines: result.lines.map((l) => ({
      batchId: l.batchId,
      expiryDate: expiryById.get(l.batchId) ?? null,
      qtyMilli: Number(l.qtyMilli),
    })),
    allocatedMilli: Number(result.allocatedMilli),
    shortfallMilli: Number(result.shortfallMilli),
    blockExpired,
  };
}

// --- Expired-batch block (PH-4; recordMovements guard) ----------------------

/**
 * Reject any outbound movement (sale or transfer out) that draws from an expired
 * batch, when the tenant blocks expired stock (always for pharmacy). Called by
 * `recordMovements` before anything is written, so the whole batch is refused
 * atomically. Writing off expired stock via an adjustment is always allowed — that
 * is how you remove it.
 */
export async function assertNoExpiredOutbound(
  ctx: RouteContext,
  movements: readonly { batchId?: string | undefined; qtyMilli: number; reason: string }[],
): Promise<void> {
  const outbound = movements.filter(
    (m) => m.batchId && m.qtyMilli < 0 && (m.reason === "sale" || m.reason === "transfer_out"),
  );
  if (outbound.length === 0) return;
  if (!(await resolveBlockExpired(ctx))) return;

  const asOf = await tenantToday(ctx);
  const ids = [...new Set(outbound.map((m) => m.batchId as string))];
  const rows = (await ctx.tx`
    select lot_no from batches
    where id = any(${ids}::uuid[]) and expiry_date is not null and expiry_date < ${asOf}::date
    limit 1
  `) as unknown as { lot_no: string }[];
  if (rows[0]) throw new ExpiredBatchError(rows[0].lot_no);
}

// --- Near-expiry scan (PH-5; worker job) ------------------------------------

export interface NearExpiryAlert {
  batchId: string;
  thresholdDays: number;
  expiryDate: string;
}

/**
 * Raise near-expiry alerts for batches that still have stock and expire within one
 * of the given day thresholds of `asOf`. Idempotent: the insert is `ON CONFLICT DO
 * NOTHING` on (tenant, batch, threshold) and only the newly inserted rows are
 * returned, so an alert fires exactly once per batch per threshold (acceptance),
 * however often the job runs. Already-expired batches are out of scope here (they
 * belong to the expiry report / the sale block). Takes a tenant tx directly so the
 * worker can call it per tenant.
 */
export async function scanNearExpiry(
  tx: RouteContext["tx"],
  thresholds: readonly number[],
  asOf: string,
): Promise<NearExpiryAlert[]> {
  const alerts: NearExpiryAlert[] = [];
  for (const threshold of thresholds) {
    const rows = (await tx`
      insert into batch_expiry_alerts (tenant_id, batch_id, threshold_days, expiry_date)
      select nullif(current_setting('app.tenant_id', true), '')::uuid,
        b.id, ${threshold}, b.expiry_date
      from batches b
      where b.expiry_date is not null
        and b.expiry_date >= ${asOf}::date
        and b.expiry_date <= (${asOf}::date + ${threshold}::int)
        and (select coalesce(sum(m.qty_milli), 0)
             from stock_movements m where m.batch_id = b.id) > 0
      on conflict (tenant_id, batch_id, threshold_days) do nothing
      returning batch_id, threshold_days, to_char(expiry_date, 'YYYY-MM-DD') as expiry_date
    `) as unknown as { batch_id: string; threshold_days: number; expiry_date: string }[];
    for (const r of rows) {
      alerts.push({
        batchId: r.batch_id,
        thresholdDays: r.threshold_days,
        expiryDate: r.expiry_date,
      });
    }
  }
  return alerts;
}

// --- Recall trace (PH-8) ----------------------------------------------------

/**
 * Given a batch, return its remaining stock by location and every sale drawn from
 * it (date, movement/sale reference, customer where known). Sale and customer refs
 * populate as sales (T23) and customers (T31) wire them; today the sale movements
 * carry `ref_id`/`ref_type` snapshots. Only the caller's locations. Backed by the (tenant_id, batch_id) index.
 */
export async function recallTrace(
  ctx: RouteContext,
  batchId: string,
): Promise<RecallTraceResponse> {
  const batch = await getBatch(ctx, batchId);
  const locs = permittedLocations(ctx);
  const remainingRows = (await ctx.tx`
    select location_id, (sum(qty_milli) * 1000)::bigint as qty_milli
    from stock_movements
    where batch_id = ${batchId} and (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
    group by location_id having sum(qty_milli) <> 0
    order by location_id asc
  `) as unknown as { location_id: string; qty_milli: string }[];
  const salesRows = (await ctx.tx`
    select id, location_id, (qty_milli * 1000)::bigint as qty_milli, occurred_at, ref_id
    from stock_movements
    where batch_id = ${batchId} and reason = 'sale'
      and (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
    order by occurred_at desc
    limit 5000
  `) as unknown as {
    id: string;
    location_id: string;
    qty_milli: string;
    occurred_at: Date;
    ref_id: string | null;
  }[];
  const remaining: BatchLocationStock[] = remainingRows.map((r) => ({
    batchId,
    locationId: r.location_id,
    qtyMilli: Number(r.qty_milli),
  }));
  return {
    batch,
    remaining,
    sales: salesRows.map((r) => ({
      movementId: r.id,
      locationId: r.location_id,
      qtyMilli: Number(r.qty_milli),
      occurredAt: new Date(r.occurred_at).toISOString(),
      saleId: r.ref_id,
      customerId: null,
      customerName: null,
    })),
  };
}
