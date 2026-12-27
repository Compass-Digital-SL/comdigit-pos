import type {
  ApproveCountBody,
  CreateStockCountBody,
  StockCount,
  StockCountLine,
  StockCountScope,
  StockCountStatus,
  SubmitCountBody,
} from "@comdigit/contracts";
import { countVarianceMilli } from "@comdigit/core";
import { ApiError, BadRequestError, ConflictError, NotFoundError } from "../../errors.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record as auditRecord } from "../audit/index.js";
import { isModuleEnabled } from "../settings/index.js";
import { recordMovements } from "./service.js";

/**
 * Stock-takes (T19). A count freezes an expected quantity per line (a snapshot of the
 * level at freeze time), counters tally the physical units (merged across counters),
 * and approving the count posts a `count_variance` movement of `counted − snapshot`
 * per line — so sales that happen after the freeze are preserved (the variance is
 * measured against the snapshot, never the live level; see `@comdigit/core`
 * stock-count.ts). Approval is a sensitive action (audited) gated on
 * `inventory.approve_variance` at the route.
 *
 * A stock-take is a licensed feature (`stock-take`), gated here as serials gate on
 * `serials-warranty`.
 */

const STOCK_TAKE_MODULE = "stock-take";

class StockTakeDisabledError extends ApiError {
  constructor() {
    super({
      status: 422,
      code: "module-feature-disabled",
      title: "Unprocessable Entity",
      detail: "Stock-takes require the 'stock-take' module, which is not enabled.",
    });
  }
}

async function assertStockTakeEnabled(ctx: RouteContext): Promise<void> {
  if (!(await isModuleEnabled(ctx.tx, ctx.tenantId, STOCK_TAKE_MODULE))) {
    throw new StockTakeDisabledError();
  }
}

// --- Row mapping -----------------------------------------------------------

type CountRow = {
  id: string;
  reference: string | null;
  location_id: string;
  scope: StockCountScope;
  scope_ref: string | null;
  status: StockCountStatus;
  note: string | null;
  frozen_at: Date | null;
  approved_at: Date | null;
};
const iso = (d: Date | null): string | null => (d == null ? null : new Date(d).toISOString());
const toCount = (r: CountRow): StockCount => ({
  id: r.id,
  reference: r.reference,
  locationId: r.location_id,
  scope: r.scope,
  scopeRef: r.scope_ref,
  status: r.status,
  note: r.note,
  frozenAt: iso(r.frozen_at),
  approvedAt: iso(r.approved_at),
});

type CountLineRow = {
  id: string;
  count_id: string;
  variant_id: string;
  batch_id: string | null;
  snapshot_qty_milli: string;
  counted_qty_milli: string;
};
const toLine = (r: CountLineRow): StockCountLine => {
  const snapshot = Number(r.snapshot_qty_milli);
  const counted = Number(r.counted_qty_milli);
  return {
    id: r.id,
    countId: r.count_id,
    variantId: r.variant_id,
    batchId: r.batch_id,
    snapshotQtyMilli: snapshot,
    countedQtyMilli: counted,
    varianceQtyMilli: Number(countVarianceMilli(BigInt(counted), BigInt(snapshot))),
  };
};

const COUNT_COLS =
  "id, reference, location_id, scope, scope_ref, status, note, frozen_at, approved_at";
const LINE_COLS =
  "id, count_id, variant_id, batch_id, (snapshot_qty_milli * 1000)::bigint as snapshot_qty_milli, (counted_qty_milli * 1000)::bigint as counted_qty_milli";

// --- Reads -----------------------------------------------------------------

async function loadCount(ctx: RouteContext, id: string): Promise<CountRow> {
  const rows = (await ctx.tx`
    select ${ctx.tx.unsafe(COUNT_COLS)} from stock_counts where id = ${id}
  `) as unknown as CountRow[];
  if (!rows[0]) throw new NotFoundError("Stock-take not found.");
  return rows[0];
}

async function loadLines(ctx: RouteContext, id: string): Promise<CountLineRow[]> {
  return (await ctx.tx`
    select ${ctx.tx.unsafe(LINE_COLS)} from stock_count_lines
    where count_id = ${id} order by variant_id asc, batch_id asc nulls first
  `) as unknown as CountLineRow[];
}

export async function getStockCount(
  ctx: RouteContext,
  id: string,
): Promise<{ count: StockCount; lines: StockCountLine[] }> {
  const [count, lines] = await Promise.all([loadCount(ctx, id), loadLines(ctx, id)]);
  return { count: toCount(count), lines: lines.map(toLine) };
}

export interface ListStockCountsArgs {
  status?: StockCountStatus | undefined;
  locationId?: string | undefined;
  limit: number;
  offset: number;
}
export async function listStockCounts(
  ctx: RouteContext,
  args: ListStockCountsArgs,
): Promise<{ counts: StockCount[]; total: number }> {
  const status = args.status ?? null;
  const loc = args.locationId ?? null;
  const totalRows = (await ctx.tx`
    select count(*)::int as n from stock_counts
    where (${status}::stock_count_status is null or status = ${status}::stock_count_status)
      and (${loc}::uuid is null or location_id = ${loc})
  `) as unknown as { n: number }[];
  const rows = (await ctx.tx`
    select ${ctx.tx.unsafe(COUNT_COLS)} from stock_counts
    where (${status}::stock_count_status is null or status = ${status}::stock_count_status)
      and (${loc}::uuid is null or location_id = ${loc})
    order by created_at desc
    limit ${args.limit} offset ${args.offset}
  `) as unknown as CountRow[];
  return { counts: rows.map(toCount), total: totalRows[0]?.n ?? 0 };
}

// --- Create (draft) --------------------------------------------------------

export async function createStockCount(
  ctx: RouteContext,
  body: CreateStockCountBody,
): Promise<{ count: StockCount; lines: StockCountLine[] }> {
  await assertStockTakeEnabled(ctx);
  try {
    const rows = (await ctx.tx`
      insert into stock_counts (tenant_id, reference, location_id, scope, scope_ref, note)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${body.reference ?? null}, ${body.locationId}, ${body.scope}::stock_count_scope,
        ${body.scopeRef ?? null}, ${body.note ?? null})
      returning ${ctx.tx.unsafe(COUNT_COLS)}
    `) as unknown as CountRow[];
    return { count: toCount(rows[0] as CountRow), lines: [] };
  } catch (err) {
    const e = err as { code?: string };
    if (e?.code === "23503") throw new BadRequestError("The location does not exist.");
    throw err;
  }
}

// --- Freeze (draft → counting): snapshot the expected levels -----------------

/**
 * Freeze the count: capture a snapshot line per in-scope variant from the current
 * levels at the count's location. Full counts every variant with a level there;
 * category/brand counts the variants whose product is in that category/brand. The
 * snapshot is what sales-during-count variance is measured against.
 */
export async function freezeStockCount(
  ctx: RouteContext,
  id: string,
): Promise<{ count: StockCount; lines: StockCountLine[] }> {
  await assertStockTakeEnabled(ctx);
  const count = await loadCount(ctx, id);
  if (count.status !== "draft") {
    throw new ConflictError(
      `Only a draft stock-take can be frozen (this one is ${count.status}).`,
      "count-not-draft",
    );
  }

  // Snapshot in-scope levels into count lines (batch-level counting is a follow-up;
  // the snapshot is at variant granularity, matching stock_levels).
  const scopeRef = count.scope_ref ?? null;
  await ctx.tx`
    insert into stock_count_lines (tenant_id, count_id, variant_id, snapshot_qty_milli)
    select nullif(current_setting('app.tenant_id', true), '')::uuid, ${id}, sl.variant_id, sl.qty_milli
    from stock_levels sl
    join variants v on v.id = sl.variant_id
    join products p on p.id = v.product_id
    where sl.location_id = ${count.location_id}
      and (
        ${count.scope}::stock_count_scope = 'full'
        or (${count.scope}::stock_count_scope = 'category' and p.category_id = ${scopeRef})
        or (${count.scope}::stock_count_scope = 'brand' and p.brand_id = ${scopeRef})
      )
    on conflict do nothing
  `;

  const rows = (await ctx.tx`
    update stock_counts set status = 'counting', frozen_at = now(), updated_at = now()
    where id = ${id}
    returning ${ctx.tx.unsafe(COUNT_COLS)}
  `) as unknown as CountRow[];
  return { count: toCount(rows[0] as CountRow), lines: (await loadLines(ctx, id)).map(toLine) };
}

// --- Submit tallies (counting): one counter's tally, merged into the line ----

export async function submitCountEntries(
  ctx: RouteContext,
  id: string,
  body: SubmitCountBody,
): Promise<{ count: StockCount; lines: StockCountLine[] }> {
  await assertStockTakeEnabled(ctx);
  const count = await loadCount(ctx, id);
  if (count.status !== "counting") {
    throw new ConflictError(
      `Tallies can only be submitted while a stock-take is counting (this one is ${count.status}).`,
      "count-not-counting",
    );
  }
  const counter = ctx.userId ?? null;
  if (!counter) throw new BadRequestError("A counter identity is required to submit a count.");

  for (const e of body.entries) {
    const batch = e.batchId ?? null;
    // Replace this counter's tally for the line (idempotent re-submit).
    await ctx.tx`
      insert into stock_count_entries (tenant_id, count_id, variant_id, batch_id, counter_user_id, qty_milli)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${id}, ${e.variantId}, ${batch}, ${counter}, ${e.qtyMilli}::numeric / 1000)
      on conflict (tenant_id, count_id, variant_id,
        coalesce(batch_id, '00000000-0000-0000-0000-000000000000'::uuid), counter_user_id)
      do update set qty_milli = excluded.qty_milli, updated_at = now()
    `;
    // Merge: the line's counted quantity is the sum of every counter's tally.
    await ctx.tx`
      insert into stock_count_lines (tenant_id, count_id, variant_id, batch_id, snapshot_qty_milli, counted_qty_milli)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${id}, ${e.variantId}, ${batch}, 0,
        (select coalesce(sum(qty_milli), 0) from stock_count_entries
         where count_id = ${id} and variant_id = ${e.variantId}
           and coalesce(batch_id, '00000000-0000-0000-0000-000000000000'::uuid)
             = coalesce(${batch}::uuid, '00000000-0000-0000-0000-000000000000'::uuid)))
      on conflict (tenant_id, count_id, variant_id,
        coalesce(batch_id, '00000000-0000-0000-0000-000000000000'::uuid))
      do update set counted_qty_milli = excluded.counted_qty_milli, updated_at = now()
    `;
  }
  return getStockCount(ctx, id);
}

// --- Review (counting → review) --------------------------------------------

export async function reviewStockCount(
  ctx: RouteContext,
  id: string,
): Promise<{ count: StockCount; lines: StockCountLine[] }> {
  await assertStockTakeEnabled(ctx);
  const count = await loadCount(ctx, id);
  if (count.status !== "counting") {
    throw new ConflictError(
      `Only a counting stock-take can go to review (this one is ${count.status}).`,
      "count-not-counting",
    );
  }
  await ctx.tx`
    update stock_counts set status = 'review', updated_at = now() where id = ${id}
  `;
  return getStockCount(ctx, id);
}

// --- Approve (review/counting → approved): post count_variance movements ------

export async function approveStockCount(
  ctx: RouteContext,
  id: string,
  body: ApproveCountBody,
): Promise<{ count: StockCount; lines: StockCountLine[] }> {
  await assertStockTakeEnabled(ctx);
  const count = await loadCount(ctx, id);
  if (count.status !== "review" && count.status !== "counting") {
    throw new ConflictError(
      `A ${count.status} stock-take cannot be approved.`,
      "count-not-approvable",
    );
  }
  const lines = await loadLines(ctx, id);
  // One count_variance movement per non-zero variance (counted − snapshot). Applied
  // on top of the live level, so post-freeze sales are preserved (stock-count.ts).
  const movements = lines
    .map((l) => ({
      line: l,
      variance: Number(
        countVarianceMilli(BigInt(l.counted_qty_milli), BigInt(l.snapshot_qty_milli)),
      ),
    }))
    .filter((m) => m.variance !== 0)
    .map((m) => ({
      variantId: m.line.variant_id,
      locationId: count.location_id,
      qtyMilli: m.variance,
      reason: "count_variance" as const,
      batchId: m.line.batch_id ?? undefined,
      refType: "stock_count",
      refId: id,
    }));
  if (movements.length > 0) await recordMovements(ctx, movements);

  const rows = (await ctx.tx`
    update stock_counts set status = 'approved', approved_at = now(),
      approved_by = ${ctx.userId ?? null}, updated_at = now()
    where id = ${id}
    returning ${ctx.tx.unsafe(COUNT_COLS)}
  `) as unknown as CountRow[];

  await auditRecord(ctx.tx, ctx.tenantId, {
    action: "inventory.count.approve",
    entityType: "stock_count",
    entityId: id,
    actorUserId: ctx.userId ?? null,
    impersonatorUserId: ctx.impersonatorUserId ?? null,
    reason: body.note ?? null,
    afterSummary: {
      locationId: count.location_id,
      varianceLines: movements.length,
      totalVarianceMilli: movements.reduce((s, m) => s + m.qtyMilli, 0),
    },
  });
  return { count: toCount(rows[0] as CountRow), lines: (await loadLines(ctx, id)).map(toLine) };
}

// --- Cancel ----------------------------------------------------------------

export async function cancelStockCount(
  ctx: RouteContext,
  id: string,
): Promise<{ count: StockCount; lines: StockCountLine[] }> {
  await assertStockTakeEnabled(ctx);
  const count = await loadCount(ctx, id);
  if (count.status === "approved" || count.status === "cancelled") {
    throw new ConflictError(`A ${count.status} stock-take cannot be cancelled.`, "count-final");
  }
  await ctx.tx`
    update stock_counts set status = 'cancelled', updated_at = now() where id = ${id}
  `;
  return getStockCount(ctx, id);
}
