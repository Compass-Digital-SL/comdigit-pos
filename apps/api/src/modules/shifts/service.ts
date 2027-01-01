import type {
  CardSettlement,
  CardSettlementItem,
  CashMovementRow,
  ListCashMovementsQuery,
  ListShiftsQuery,
  ResolveCardItemBody,
  ShiftDetail,
  ShiftReport,
  ShiftSummary,
} from "@comdigit/contracts";
import { shiftReportToWire } from "@comdigit/core";
import { ConflictError, NotFoundError } from "../../errors.js";
import { permittedLocations } from "../../location-scope.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record as auditRecord } from "../audit/index.js";
import { settleUncertainCardTender } from "../payments/index.js";
import { computeReport } from "./report.js";

/**
 * Back-office reads and the card-item resolution (T25). Shifts are written only by
 * the `shift.*` commands (handlers.ts). Every read is limited to the caller's
 * permitted locations; a shift elsewhere reads as 404.
 */

type Row = Record<string, unknown>;

const num = (v: unknown): number => Number(v);
const numOrNull = (v: unknown): number | null => (v === null ? null : Number(v));
const text = (v: unknown): string | null => (v as string | null) ?? null;
const iso = (v: unknown): string => new Date(v as string).toISOString();
const isoOrNull = (v: unknown): string | null => (v === null ? null : iso(v));

const toSummary = (r: Row): ShiftSummary => ({
  id: r.id as string,
  terminalId: r.terminal_id as string,
  locationId: r.location_id as string,
  businessDate: r.business_date as string,
  status: r.status as ShiftSummary["status"],
  currency: r.currency as string,
  openedAt: iso(r.opened_at),
  openedBy: r.opened_by as string,
  closedAt: isoOrNull(r.closed_at),
  closedBy: text(r.closed_by),
  floatMinor: num(r.float_minor),
  expectedMinor: numOrNull(r.expected_minor),
  countedMinor: numOrNull(r.counted_minor),
  varianceMinor: numOrNull(r.variance_minor),
  varianceFlagged: r.variance_flagged as boolean,
  openCardItems: num(r.open_card_items),
  flags: Array.isArray(r.flags) ? (r.flags as string[]) : [],
});

const toItem = (r: Row): CardSettlementItem => ({
  id: r.id as string,
  shiftId: r.shift_id as string,
  status: r.status as CardSettlementItem["status"],
  approvalCode: text(r.approval_code),
  last4: text(r.last4),
  posAmountMinor: numOrNull(r.pos_amount_minor),
  bankAmountMinor: numOrNull(r.bank_amount_minor),
  resolution: (r.resolution as CardSettlementItem["resolution"]) ?? null,
  resolutionNote: text(r.resolution_note),
  resolvedAt: isoOrNull(r.resolved_at),
});

const summaryColumns = (ctx: RouteContext) => ctx.tx`
  s.id, s.terminal_id, s.location_id, s.business_date::text as business_date, s.status, s.currency,
  s.opened_at, s.opened_by, s.closed_at, s.closed_by, s.float_minor, s.expected_minor,
  s.counted_minor, s.variance_minor, s.variance_flagged, s.flags, s.z_report,
  (select count(*)::int from card_settlement_items i
    where i.shift_id = s.id and i.status <> 'matched' and i.resolution is null) as open_card_items
`;

export async function listShifts(
  ctx: RouteContext,
  q: ListShiftsQuery,
): Promise<{ shifts: ShiftSummary[]; total: number }> {
  const locs = permittedLocations(ctx);
  const { tx } = ctx;
  const where = tx`
    where (${locs}::uuid[] is null or s.location_id = any(${locs}::uuid[]))
      and (${q.terminalId ?? null}::uuid is null or s.terminal_id = ${q.terminalId ?? null})
      and (${q.locationId ?? null}::uuid is null or s.location_id = ${q.locationId ?? null})
      and (${q.businessDate ?? null}::date is null or s.business_date = ${q.businessDate ?? null}::date)
      and (${q.status ?? null}::shift_status is null or s.status = ${q.status ?? null})
      ${q.review === "variance" ? tx`and s.variance_flagged` : tx``}
      ${
        q.review === "cards"
          ? tx`and exists (select 1 from card_settlement_items i
              where i.shift_id = s.id and i.status <> 'matched' and i.resolution is null)`
          : tx``
      }
      ${q.review === "no_report" ? tx`and s.flags @> '["card_not_reconciled"]'::jsonb` : tx``}
  `;
  const totals = (await tx`select count(*)::int as n from shifts s ${where}`) as unknown as {
    n: number;
  }[];
  const rows = (await tx`
    select ${summaryColumns(ctx)} from shifts s ${where}
    order by s.opened_at desc, s.id desc
    limit ${q.limit ?? 50} offset ${q.offset ?? 0}
  `) as unknown as Row[];
  return { shifts: rows.map(toSummary), total: totals[0]?.n ?? 0 };
}

export async function getShift(ctx: RouteContext, id: string): Promise<ShiftDetail> {
  const { tx } = ctx;
  const locs = permittedLocations(ctx);
  const rows = (await tx`
    select ${summaryColumns(ctx)} from shifts s
    where s.id = ${id} and (${locs}::uuid[] is null or s.location_id = any(${locs}::uuid[]))
  `) as unknown as Row[];
  const row = rows[0];
  if (!row) throw new NotFoundError("Shift not found.");
  const summary = toSummary(row);

  // The live figures: an X while open; after close they only reveal late postings.
  const live = shiftReportToWire(await computeReport(tx, summary, 0));
  const frozen = row.z_report as ShiftReport | null;
  const counts = (await tx`
    select denomination_minor, quantity from shift_counts
    where shift_id = ${id} order by denomination_minor desc
  `) as unknown as Row[];

  return {
    ...summary,
    report: frozen ?? live,
    lateCashMinor: frozen ? live.cash.expectedMinor - frozen.cash.expectedMinor : 0,
    counts: counts.map((c) => ({
      denominationMinor: num(c.denomination_minor),
      quantity: num(c.quantity),
    })),
    settlement: await loadSettlement(ctx, id),
    cardItems: await loadCardItems(ctx, id),
  };
}

async function loadSettlement(ctx: RouteContext, shiftId: string): Promise<CardSettlement | null> {
  const heads = (await ctx.tx`
    select id, source, reference, reported_minor, bank_total_minor, pos_total_minor
    from card_settlements where shift_id = ${shiftId}
  `) as unknown as Row[];
  const head = heads[0];
  if (!head) return null;
  return {
    id: head.id as string,
    source: head.source as CardSettlement["source"],
    reference: text(head.reference),
    reportedMinor: num(head.reported_minor),
    bankTotalMinor: num(head.bank_total_minor),
    posTotalMinor: num(head.pos_total_minor),
  };
}

async function loadCardItems(ctx: RouteContext, shiftId: string): Promise<CardSettlementItem[]> {
  // Bounded: the close command carries at most 2,000 bank lines. Open items first.
  const items = (await ctx.tx`
    select id, shift_id, status, approval_code, last4, pos_amount_minor, bank_amount_minor,
      resolution, resolution_note, resolved_at
    from card_settlement_items where shift_id = ${shiftId}
    order by (status <> 'matched' and resolution is null) desc, status desc, id
  `) as unknown as Row[];
  return items.map(toItem);
}

export async function listCashMovements(
  ctx: RouteContext,
  q: ListCashMovementsQuery,
): Promise<{ movements: CashMovementRow[]; total: number }> {
  const locs = permittedLocations(ctx);
  const where = ctx.tx`
    where (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
      and (${q.shiftId ?? null}::uuid is null or shift_id = ${q.shiftId ?? null})
      and (${q.locationId ?? null}::uuid is null or location_id = ${q.locationId ?? null})
      and (${q.kind ?? null}::cash_movement_kind is null or kind = ${q.kind ?? null})
  `;
  const totals = (await ctx.tx`
    select count(*)::int as n from cash_movements ${where}
  `) as unknown as { n: number }[];
  const rows = (await ctx.tx`
    select id, shift_id, terminal_id, location_id, business_date::text as business_date, kind,
      amount_minor, currency, reason, actor_id, authorised_by, authorised, sale_id, return_id, occurred_at
    from cash_movements ${where}
    order by occurred_at desc, id desc
    limit ${q.limit ?? 50} offset ${q.offset ?? 0}
  `) as unknown as Row[];
  return {
    total: totals[0]?.n ?? 0,
    movements: rows.map((r) => ({
      id: r.id as string,
      shiftId: text(r.shift_id),
      terminalId: r.terminal_id as string,
      locationId: r.location_id as string,
      businessDate: r.business_date as string,
      kind: r.kind as CashMovementRow["kind"],
      amountMinor: num(r.amount_minor),
      currency: r.currency as string,
      reason: text(r.reason),
      actorId: text(r.actor_id),
      authorisedBy: text(r.authorised_by),
      authorised: r.authorised as boolean,
      saleId: text(r.sale_id),
      returnId: text(r.return_id),
      occurredAt: iso(r.occurred_at),
    })),
  };
}

/**
 * Settle one open card item. An `uncertain` tender is decided (approved or voided on
 * the machine), which also updates the tender; any other item is explained. Audited.
 */
export async function resolveCardItem(
  ctx: RouteContext,
  id: string,
  body: ResolveCardItemBody,
): Promise<CardSettlementItem> {
  const locs = permittedLocations(ctx);
  const rows = (await ctx.tx`
    select status, resolution, card_tender_id from card_settlement_items
    where id = ${id} and (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
    for update
  `) as unknown as {
    status: CardSettlementItem["status"];
    resolution: string | null;
    card_tender_id: string | null;
  }[];
  const item = rows[0];
  if (!item) throw new NotFoundError("Card settlement item not found.");
  if (item.status === "matched") throw new ConflictError("This card transaction already matches.");
  if (item.resolution) throw new ConflictError("This item is already resolved.");
  if ((item.status === "uncertain") !== (body.resolution !== "explained")) {
    throw new ConflictError(
      item.status === "uncertain"
        ? "An uncertain card payment must be marked approved or voided."
        : "An unmatched transaction can only be explained.",
    );
  }

  const updated = (await ctx.tx`
    update card_settlement_items set resolution = ${body.resolution}, resolution_note = ${body.note},
      resolved_by_user_id = ${ctx.userId ?? null}, resolved_at = now()
    where id = ${id}
    returning id, shift_id, status, approval_code, last4, pos_amount_minor, bank_amount_minor,
      resolution, resolution_note, resolved_at
  `) as unknown as Row[];
  if (item.card_tender_id && body.resolution !== "explained") {
    const settled = await settleUncertainCardTender(ctx, {
      cardTenderId: item.card_tender_id,
      state: body.resolution,
      note: body.note,
    });
    // Throwing rolls the item back: it must never contradict the tender.
    if (!settled) {
      throw new ConflictError("The terminal has already resolved this card payment the other way.");
    }
  }
  await auditRecord(ctx.tx, ctx.tenantId, {
    action: "shift.card_item.resolved",
    entityType: "card_settlement_item",
    entityId: id,
    ...(ctx.userId ? { actorUserId: ctx.userId } : {}),
    reason: body.note,
    beforeSummary: { status: item.status },
    afterSummary: { resolution: body.resolution },
  });
  return toItem(updated[0] as Row);
}
