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
import { assertLocationAllowed, permittedLocations } from "../../location-scope.js";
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
 * `inventory.approve_variance` at the route. A line nobody counted is left alone
 * unless the approver confirms it is zero.
 *
 * Every step locks the count row first, so two requests cannot both act on the same
 * status, and needs its permission at the count's location.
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
  counted: boolean;
  my_qty_milli: string | null;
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
    counted: r.counted,
    countedQtyMilli: counted,
    myQtyMilli: r.my_qty_milli === null ? null : Number(r.my_qty_milli),
    varianceQtyMilli: varianceOf(r),
  };
};

/** What approval posts for the line. A line nobody counted says nothing about its stock. */
const varianceOf = (r: CountLineRow): number =>
  r.counted
    ? Number(countVarianceMilli(BigInt(r.counted_qty_milli), BigInt(r.snapshot_qty_milli)))
    : 0;

const COUNT_COLS =
  "id, reference, location_id, scope, scope_ref, status, note, frozen_at, approved_at";

// --- Reads -----------------------------------------------------------------

async function loadCount(ctx: RouteContext, id: string): Promise<CountRow> {
  const rows = (await ctx.tx`
    select ${ctx.tx.unsafe(COUNT_COLS)} from stock_counts where id = ${id}
  `) as unknown as CountRow[];
  if (!rows[0]) throw new NotFoundError("Stock-take not found.");
  return rows[0];
}

/**
 * Load a count to change it. The row lock makes concurrent requests take turns, so
 * the second one sees the status the first one left.
 */
async function lockCount(ctx: RouteContext, id: string): Promise<CountRow> {
  const rows = (await ctx.tx`
    select ${ctx.tx.unsafe(COUNT_COLS)} from stock_counts where id = ${id} for update
  `) as unknown as CountRow[];
  if (!rows[0]) throw new NotFoundError("Stock-take not found.");
  assertLocationAllowed(ctx, rows[0].location_id);
  return rows[0];
}

async function loadLines(ctx: RouteContext, id: string): Promise<CountLineRow[]> {
  return (await ctx.tx`
    select l.id, l.count_id, l.variant_id, l.batch_id,
      (l.snapshot_qty_milli * 1000)::bigint as snapshot_qty_milli,
      (l.counted_qty_milli * 1000)::bigint as counted_qty_milli,
      coalesce(e.counted, false) as counted, e.my_qty_milli
    from stock_count_lines l
    left join (
      select variant_id, batch_id, true as counted,
        (sum(qty_milli) filter (where counter_user_id = ${ctx.userId ?? null}::uuid) * 1000)::bigint
          as my_qty_milli
      from stock_count_entries where count_id = ${id}
      group by variant_id, batch_id
    ) e on e.variant_id = l.variant_id and e.batch_id is not distinct from l.batch_id
    where l.count_id = ${id} order by l.variant_id asc, l.batch_id asc nulls first
  `) as unknown as CountLineRow[];
}

export async function getStockCount(
  ctx: RouteContext,
  id: string,
): Promise<{ count: StockCount; lines: StockCountLine[] }> {
  const count = await loadCount(ctx, id);
  assertLocationAllowed(ctx, count.location_id);
  return { count: toCount(count), lines: (await loadLines(ctx, id)).map(toLine) };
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
  const locs = permittedLocations(ctx);
  const totalRows = (await ctx.tx`
    select count(*)::int as n from stock_counts
    where (${status}::stock_count_status is null or status = ${status}::stock_count_status)
      and (${loc}::uuid is null or location_id = ${loc})
      and (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
  `) as unknown as { n: number }[];
  const rows = (await ctx.tx`
    select ${ctx.tx.unsafe(COUNT_COLS)} from stock_counts
    where (${status}::stock_count_status is null or status = ${status}::stock_count_status)
      and (${loc}::uuid is null or location_id = ${loc})
      and (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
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
  const count = await lockCount(ctx, id);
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

/**
 * 400 if a variant is unknown, or outside a category/brand count: one stray item
 * found on the shelf says nothing about the rest of that product's stock.
 */
async function assertInScope(
  ctx: RouteContext,
  count: CountRow,
  variantIds: string[],
): Promise<void> {
  const rows = (await ctx.tx`
    select v.id, p.sku,
      (${count.scope}::stock_count_scope = 'full'
        or (${count.scope}::stock_count_scope = 'category' and p.category_id = ${count.scope_ref})
        or (${count.scope}::stock_count_scope = 'brand' and p.brand_id = ${count.scope_ref})
        or exists (select 1 from stock_count_lines l
          where l.count_id = ${count.id} and l.variant_id = v.id)) as in_scope
    from variants v join products p on p.id = v.product_id
    where v.id = any(${variantIds}::uuid[])
  `) as unknown as { id: string; sku: string; in_scope: boolean | null }[];
  if (rows.length < variantIds.length) {
    throw new BadRequestError("A counted product does not exist.");
  }
  const outside = rows.filter((r) => !r.in_scope).map((r) => r.sku);
  if (outside.length > 0) {
    throw new BadRequestError(
      `Not part of this ${count.scope} stock-take: ${outside.join(", ")}. Remove from your count.`,
    );
  }
}

// --- Submit tallies (counting): one counter's tally, merged into the line ----

export async function submitCountEntries(
  ctx: RouteContext,
  id: string,
  body: SubmitCountBody,
): Promise<{ count: StockCount; lines: StockCountLine[] }> {
  await assertStockTakeEnabled(ctx);
  const count = await lockCount(ctx, id);
  if (count.status !== "counting") {
    throw new ConflictError(
      `Tallies can only be submitted while a stock-take is counting (this one is ${count.status}).`,
      "count-not-counting",
    );
  }
  const counter = ctx.userId ?? null;
  if (!counter) throw new BadRequestError("A counter identity is required to submit a count.");

  // The snapshot is per variant, so a per-batch tally has nothing to compare with.
  if (body.entries.some((e) => e.batchId)) {
    throw new BadRequestError("Stock-takes count per product, not per batch.");
  }
  // Two barcodes can name one variant, so add up the entries for it.
  const tallies = new Map<string, number>();
  for (const e of body.entries) {
    const variantId = e.variantId.toLowerCase();
    tallies.set(variantId, (tallies.get(variantId) ?? 0) + e.qtyMilli);
  }
  const variantIds = [...tallies.keys()];
  await assertInScope(ctx, count, variantIds);

  // Replace this counter's tallies (idempotent re-submit).
  await ctx.tx`
    insert into stock_count_entries (tenant_id, count_id, variant_id, counter_user_id, qty_milli)
    select nullif(current_setting('app.tenant_id', true), '')::uuid, ${id}, t.variant_id,
      ${counter}, t.qty_milli::numeric / 1000
    from unnest(${variantIds}::uuid[], ${[...tallies.values()].map(String)}::bigint[])
      as t (variant_id, qty_milli)
    on conflict (tenant_id, count_id, variant_id,
      coalesce(batch_id, '00000000-0000-0000-0000-000000000000'::uuid), counter_user_id)
    do update set qty_milli = excluded.qty_milli, updated_at = now()
  `;
  // Merge: a line's counted quantity is the sum of every counter's tally. A variant
  // the freeze did not list gets its level at the freeze (the level now, less what
  // moved since) as its snapshot, or its stock would be added a second time.
  await ctx.tx`
    insert into stock_count_lines (tenant_id, count_id, variant_id, snapshot_qty_milli, counted_qty_milli)
    select nullif(current_setting('app.tenant_id', true), '')::uuid, c.id, t.variant_id,
      coalesce((select qty_milli from stock_levels
        where variant_id = t.variant_id and location_id = c.location_id), 0)
      - coalesce((select sum(qty_milli) from stock_movements
        where variant_id = t.variant_id and location_id = c.location_id
          and created_at > c.frozen_at), 0),
      (select sum(qty_milli) from stock_count_entries
        where count_id = c.id and variant_id = t.variant_id and batch_id is null)
    from unnest(${variantIds}::uuid[]) as t (variant_id)
    join stock_counts c on c.id = ${id}
    on conflict (tenant_id, count_id, variant_id,
      coalesce(batch_id, '00000000-0000-0000-0000-000000000000'::uuid))
    do update set counted_qty_milli = excluded.counted_qty_milli, updated_at = now()
  `;
  return getStockCount(ctx, id);
}

// --- Review (counting → review) --------------------------------------------

export async function reviewStockCount(
  ctx: RouteContext,
  id: string,
): Promise<{ count: StockCount; lines: StockCountLine[] }> {
  await assertStockTakeEnabled(ctx);
  const count = await lockCount(ctx, id);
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

// --- Approve (review → approved): post count_variance movements ------

export async function approveStockCount(
  ctx: RouteContext,
  id: string,
  body: ApproveCountBody,
): Promise<{ count: StockCount; lines: StockCountLine[] }> {
  await assertStockTakeEnabled(ctx);
  const count = await lockCount(ctx, id);
  if (count.status !== "review") {
    throw new ConflictError(
      `Only a stock-take in review can be approved (this one is ${count.status}).`,
      "count-not-approvable",
    );
  }
  if (body.uncountedAsZero) await countRestAsZero(ctx, count);
  const lines = await loadLines(ctx, id);
  // One count_variance movement per non-zero variance (counted − snapshot). Applied
  // on top of the live level, so post-freeze sales are preserved (stock-count.ts).
  const movements = lines
    .map((l) => ({ line: l, variance: varianceOf(l) }))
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
      uncountedLines: lines.filter((l) => !l.counted).length,
      uncountedAsZero: body.uncountedAsZero ?? false,
    },
  });
  return { count: toCount(rows[0] as CountRow), lines: (await loadLines(ctx, id)).map(toLine) };
}

/**
 * The approver confirms that whatever nobody counted is not there now: a tally of 0
 * each. The confirmation is about today's shelf, so these lines are compared with the
 * live level (locked until the variance is posted), not the freeze. Otherwise what
 * sold since the freeze would be taken out twice.
 */
async function countRestAsZero(ctx: RouteContext, count: CountRow): Promise<void> {
  const approver = ctx.userId ?? null;
  if (!approver) throw new BadRequestError("An approver identity is required to confirm zeros.");
  await ctx.tx`
    with live as (
      select variant_id, qty_milli from stock_levels
      where location_id = ${count.location_id} and variant_id in (
        select l.variant_id from stock_count_lines l
        where l.count_id = ${count.id} and not exists (
          select 1 from stock_count_entries e
          where e.count_id = l.count_id and e.variant_id = l.variant_id
            and e.batch_id is not distinct from l.batch_id))
      order by variant_id for update
    )
    update stock_count_lines l set snapshot_qty_milli = live.qty_milli, updated_at = now()
    from live where l.count_id = ${count.id} and l.variant_id = live.variant_id
  `;
  await ctx.tx`
    insert into stock_count_entries
      (tenant_id, count_id, variant_id, batch_id, counter_user_id, qty_milli)
    select l.tenant_id, l.count_id, l.variant_id, l.batch_id, ${approver}, 0
    from stock_count_lines l
    where l.count_id = ${count.id} and not exists (
      select 1 from stock_count_entries e
      where e.count_id = l.count_id and e.variant_id = l.variant_id
        and e.batch_id is not distinct from l.batch_id)
  `;
}

// --- Cancel ----------------------------------------------------------------

export async function cancelStockCount(
  ctx: RouteContext,
  id: string,
): Promise<{ count: StockCount; lines: StockCountLine[] }> {
  await assertStockTakeEnabled(ctx);
  const count = await lockCount(ctx, id);
  if (count.status === "approved" || count.status === "cancelled") {
    throw new ConflictError(`A ${count.status} stock-take cannot be cancelled.`, "count-final");
  }
  await ctx.tx`
    update stock_counts set status = 'cancelled', updated_at = now() where id = ${id}
  `;
  return getStockCount(ctx, id);
}
