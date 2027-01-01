import type {
  ReceiptGap,
  RefundTenderRow,
  SaleDetail,
  SaleLineRow,
  SaleReturnDetail,
  SaleReturnSummary,
  SaleSummary,
  SaleTenderRow,
} from "@comdigit/contracts";
import { NotFoundError } from "../../errors.js";
import { permittedLocations } from "../../location-scope.js";
import type { RouteContext } from "../../registry/define-route.js";

/**
 * The `sales` module read surface (T23): the back-office sales list and detail
 * (UI lands in T30) and server-side receipt-gap detection. Reads are location
 * scoped like the rest of the API (a location-limited manager sees only their
 * sales). Writes happen only through the `sale.complete` ingestion handler
 * (ingest.ts); there is no write route — a sale is a terminal command.
 */

type SaleRow = {
  id: string;
  receipt_no: string;
  terminal_id: string;
  location_id: string;
  channel: SaleSummary["channel"];
  status: SaleSummary["status"];
  business_date: string | Date;
  occurred_at: Date;
  currency: string;
  subtotal_minor: string;
  line_discount_minor: string;
  order_discount_minor: string;
  net_minor: string;
  tax_total_minor: string;
  total_minor: string;
  cash_rounding_minor: string;
  payable_minor: string;
  change_minor: string;
  loyalty_earned: number;
  loyalty_redeemed: number;
  customer_id: string | null;
  customer_name: string | null;
  flags: string[];
};

const toDay = (v: string | Date): string =>
  v instanceof Date ? v.toISOString().slice(0, 10) : String(v).slice(0, 10);

const toSummary = (r: SaleRow): SaleSummary => ({
  id: r.id,
  receiptNo: r.receipt_no,
  terminalId: r.terminal_id,
  locationId: r.location_id,
  channel: r.channel,
  status: r.status,
  businessDate: toDay(r.business_date),
  occurredAt: new Date(r.occurred_at).toISOString(),
  currency: r.currency,
  totalMinor: Number(r.total_minor),
  payableMinor: Number(r.payable_minor),
  customerId: r.customer_id,
  customerName: r.customer_name,
  flags: Array.isArray(r.flags) ? r.flags : [],
});

export interface ListSalesArgs {
  terminalId?: string | undefined;
  locationId?: string | undefined;
  businessDate?: string | undefined;
  status?: SaleSummary["status"] | undefined;
  limit: number;
  offset: number;
}

export async function listSales(
  ctx: RouteContext,
  args: ListSalesArgs,
): Promise<{ sales: SaleSummary[]; total: number }> {
  const terminal = args.terminalId ?? null;
  const loc = args.locationId ?? null;
  const day = args.businessDate ?? null;
  const status = args.status ?? null;
  const locs = permittedLocations(ctx);
  const where = ctx.tx`
    where (${terminal}::uuid is null or terminal_id = ${terminal})
      and (${loc}::uuid is null or location_id = ${loc})
      and (${day}::date is null or business_date = ${day}::date)
      and (${status}::sale_status is null or status = ${status})
      and (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
  `;
  const totalRows = (await ctx.tx`select count(*)::int as n from sales ${where}`) as unknown as {
    n: number;
  }[];
  const rows = (await ctx.tx`
    select id, receipt_no, terminal_id, location_id, channel, status, business_date, occurred_at,
      currency, subtotal_minor, line_discount_minor, order_discount_minor, net_minor, tax_total_minor,
      total_minor, cash_rounding_minor, payable_minor, change_minor, loyalty_earned, loyalty_redeemed,
      customer_id, customer_name, flags
    from sales ${where}
    order by occurred_at desc, id desc
    limit ${args.limit} offset ${args.offset}
  `) as unknown as SaleRow[];
  return { sales: rows.map(toSummary), total: totalRows[0]?.n ?? 0 };
}

export async function getSale(ctx: RouteContext, id: string): Promise<SaleDetail> {
  const rows = (await ctx.tx`
    select id, receipt_no, terminal_id, location_id, channel, status, business_date, occurred_at,
      currency, subtotal_minor, line_discount_minor, order_discount_minor, net_minor, tax_total_minor,
      total_minor, cash_rounding_minor, payable_minor, change_minor, loyalty_earned, loyalty_redeemed,
      customer_id, customer_name, flags
    from sales where id = ${id}
  `) as unknown as SaleRow[];
  const head = rows[0];
  if (!head) throw new NotFoundError("Sale not found.");
  const locs = permittedLocations(ctx);
  if (locs && !locs.includes(head.location_id.toLowerCase()))
    throw new NotFoundError("Sale not found.");

  const lineRows = (await ctx.tx`
    select line_no, variant_id, name, (qty_milli * 1000)::bigint as qty_milli, unit_price_minor,
      line_discount_minor, order_discount_share_minor, tax_ppm, net_minor, tax_minor, gross_minor, mrp_minor
    from sale_lines where sale_id = ${id} order by line_no asc
  `) as unknown as Record<string, unknown>[];
  const lines: SaleLineRow[] = lineRows.map((r) => ({
    lineNo: Number(r.line_no),
    variantId: r.variant_id as string,
    name: (r.name as string | null) ?? null,
    qtyMilli: Number(r.qty_milli),
    unitPriceMinor: Number(r.unit_price_minor),
    lineDiscountMinor: Number(r.line_discount_minor),
    orderDiscountShareMinor: Number(r.order_discount_share_minor),
    taxPpm: Number(r.tax_ppm),
    netMinor: Number(r.net_minor),
    taxMinor: Number(r.tax_minor),
    grossMinor: Number(r.gross_minor),
    mrpMinor: r.mrp_minor === null ? null : Number(r.mrp_minor),
  }));

  const tenderRows = (await ctx.tx`
    select t.seq, t.kind, t.amount_minor, t.currency, t.points_redeemed,
      c.approval_code, c.last4, c.state as card_state, c.void_reference, c.authorised_by
    from sale_tenders t
    left join card_tenders c on c.sale_id = t.sale_id and c.tender_seq = t.seq
    where t.sale_id = ${id} order by t.seq asc
  `) as unknown as Record<string, unknown>[];
  const tenders: SaleTenderRow[] = tenderRows.map((r) => ({
    seq: Number(r.seq),
    kind: r.kind as SaleTenderRow["kind"],
    amountMinor: Number(r.amount_minor),
    currency: r.currency as string,
    pointsRedeemed: r.points_redeemed === null ? null : Number(r.points_redeemed),
    card: r.card_state
      ? {
          approvalCode: (r.approval_code as string | null) ?? null,
          last4: (r.last4 as string | null) ?? null,
          state: r.card_state as "approved" | "uncertain" | "voided",
          voidReference: (r.void_reference as string | null) ?? null,
          authorisedBy: (r.authorised_by as string | null) ?? null,
        }
      : null,
  }));

  return {
    ...toSummary(head),
    subtotalMinor: Number(head.subtotal_minor),
    lineDiscountMinor: Number(head.line_discount_minor),
    orderDiscountMinor: Number(head.order_discount_minor),
    netMinor: Number(head.net_minor),
    taxTotalMinor: Number(head.tax_total_minor),
    cashRoundingMinor: Number(head.cash_rounding_minor),
    changeMinor: Number(head.change_minor),
    loyaltyEarned: Number(head.loyalty_earned),
    loyaltyRedeemed: Number(head.loyalty_redeemed),
    lines,
    tenders,
  };
}

/**
 * Detect receipt-number gaps per terminal (data-model "Numbering": gap detection
 * server-side). Returns every missing `receipt_seq` between the lowest and highest
 * seen for each terminal — a receipt that never arrived (lost command, out-of-order).
 */
export async function receiptGaps(
  ctx: RouteContext,
  terminalId?: string | undefined,
): Promise<ReceiptGap[]> {
  const terminal = terminalId ?? null;
  const locs = permittedLocations(ctx);
  const rows = (await ctx.tx`
    with bounds as (
      select terminal_id, min(receipt_seq) as lo, max(receipt_seq) as hi
      from sales
      where (${terminal}::uuid is null or terminal_id = ${terminal})
        and (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
      group by terminal_id
    ),
    expected as (
      select b.terminal_id, generate_series(b.lo, b.hi) as seq from bounds b
    )
    select e.terminal_id, e.seq as missing_seq
    from expected e
    left join sales s on s.terminal_id = e.terminal_id and s.receipt_seq = e.seq
    where s.id is null
    order by e.terminal_id, e.seq
    limit 1000
  `) as unknown as { terminal_id: string; missing_seq: number }[];
  return rows.map((r) => ({ terminalId: r.terminal_id, missingSeq: Number(r.missing_seq) }));
}

// --- Returns / reversals read surface (T24; UI in T30) ----------------------

type ReturnRow = {
  id: string;
  original_sale_id: string | null;
  kind: SaleReturnSummary["kind"];
  blind: boolean;
  terminal_id: string;
  location_id: string;
  reason: string;
  business_date: string | Date;
  occurred_at: Date;
  currency: string;
  refund_total_minor: string;
  loyalty_reversed: number;
  credit_reversed_minor: string;
  flags: string[];
};

const toReturnSummary = (r: ReturnRow): SaleReturnSummary => ({
  id: r.id,
  originalSaleId: r.original_sale_id,
  kind: r.kind,
  blind: r.blind,
  terminalId: r.terminal_id,
  locationId: r.location_id,
  reason: r.reason,
  businessDate: toDay(r.business_date),
  occurredAt: new Date(r.occurred_at).toISOString(),
  currency: r.currency,
  refundTotalMinor: Number(r.refund_total_minor),
  loyaltyReversed: Number(r.loyalty_reversed),
  creditReversedMinor: Number(r.credit_reversed_minor),
  flags: Array.isArray(r.flags) ? r.flags : [],
});

export interface ListReturnsArgs {
  originalSaleId?: string | undefined;
  terminalId?: string | undefined;
  locationId?: string | undefined;
  businessDate?: string | undefined;
  kind?: SaleReturnSummary["kind"] | undefined;
  limit: number;
  offset: number;
}

export async function listReturns(
  ctx: RouteContext,
  args: ListReturnsArgs,
): Promise<{ returns: SaleReturnSummary[]; total: number }> {
  const original = args.originalSaleId ?? null;
  const terminal = args.terminalId ?? null;
  const loc = args.locationId ?? null;
  const day = args.businessDate ?? null;
  const kind = args.kind ?? null;
  const locs = permittedLocations(ctx);
  const where = ctx.tx`
    where (${original}::uuid is null or original_sale_id = ${original})
      and (${terminal}::uuid is null or terminal_id = ${terminal})
      and (${loc}::uuid is null or location_id = ${loc})
      and (${day}::date is null or business_date = ${day}::date)
      and (${kind}::sale_return_kind is null or kind = ${kind})
      and (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))
  `;
  const totalRows = (await ctx.tx`
    select count(*)::int as n from sale_returns ${where}
  `) as unknown as { n: number }[];
  const rows = (await ctx.tx`
    select id, original_sale_id, kind, blind, terminal_id, location_id, reason, business_date,
      occurred_at, currency, refund_total_minor, loyalty_reversed, credit_reversed_minor, flags
    from sale_returns ${where}
    order by occurred_at desc, id desc
    limit ${args.limit} offset ${args.offset}
  `) as unknown as ReturnRow[];
  return { returns: rows.map(toReturnSummary), total: totalRows[0]?.n ?? 0 };
}

export async function getSaleReturn(ctx: RouteContext, id: string): Promise<SaleReturnDetail> {
  const rows = (await ctx.tx`
    select id, original_sale_id, kind, blind, terminal_id, location_id, reason, business_date,
      occurred_at, currency, refund_total_minor, loyalty_reversed, credit_reversed_minor, flags
    from sale_returns where id = ${id}
  `) as unknown as ReturnRow[];
  const head = rows[0];
  if (!head) throw new NotFoundError("Return not found.");
  const locs = permittedLocations(ctx);
  if (locs && !locs.includes(head.location_id.toLowerCase()))
    throw new NotFoundError("Return not found.");

  const lineRows = (await ctx.tx`
    select sale_line_no, variant_id, name, (qty_milli * 1000)::bigint as qty_milli,
      disposition, writeoff_reason, net_minor, tax_minor, gross_minor
    from sale_return_lines where return_id = ${id} order by id asc
  `) as unknown as Record<string, unknown>[];
  const lines = lineRows.map((r) => ({
    lineNo: r.sale_line_no === null ? 0 : Number(r.sale_line_no),
    variantId: r.variant_id as string,
    name: (r.name as string | null) ?? null,
    qtyMilli: Number(r.qty_milli),
    disposition: r.disposition as "restock" | "writeoff",
    writeoffReason: (r.writeoff_reason as string | null) ?? null,
    netMinor: Number(r.net_minor),
    taxMinor: Number(r.tax_minor),
    grossMinor: Number(r.gross_minor),
  }));

  const refundRows = (await ctx.tx`
    select seq, kind, amount_minor, currency, card_reference, points_refunded
    from sale_refund_tenders where return_id = ${id} order by seq asc
  `) as unknown as Record<string, unknown>[];
  const refunds: RefundTenderRow[] = refundRows.map((r) => ({
    seq: Number(r.seq),
    kind: r.kind as RefundTenderRow["kind"],
    amountMinor: Number(r.amount_minor),
    currency: r.currency as string,
    cardReference: (r.card_reference as string | null) ?? null,
    pointsRefunded: r.points_refunded === null ? null : Number(r.points_refunded),
  }));

  return { ...toReturnSummary(head), lines, refunds };
}
