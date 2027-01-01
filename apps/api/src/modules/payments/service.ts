import type { CardTenderRow } from "@comdigit/contracts";
import type { PosCardTransaction } from "@comdigit/core";
import type { TenantTx } from "../../db.js";
import { permittedLocations } from "../../location-scope.js";
import type { RouteContext } from "../../registry/define-route.js";

/**
 * The `payments` module read surface (T23). In R1 this is the card-tender review
 * queue (ADR-0011): the back office and the shift-close reconciliation (T25) read
 * card tenders — especially those in the `uncertain` state awaiting resolution —
 * and match them against the bank machine's settlement report. Card tenders are
 * written as part of sale ingestion (sales/ingest.ts); resolution is the
 * `card.tender_uncertain_resolve` command. There is no write route.
 */

type CardTenderDbRow = {
  id: string;
  sale_id: string;
  tender_seq: number;
  approval_code: string | null;
  last4: string | null;
  state: CardTenderRow["state"];
  void_reference: string | null;
  authorised_by: string | null;
  amount_minor: string;
  currency: string;
  resolved_at: Date | null;
};

const toRow = (r: CardTenderDbRow): CardTenderRow => ({
  id: r.id,
  saleId: r.sale_id,
  tenderSeq: Number(r.tender_seq),
  approvalCode: r.approval_code,
  last4: r.last4,
  state: r.state,
  voidReference: r.void_reference,
  authorisedBy: r.authorised_by,
  amountMinor: Number(r.amount_minor),
  currency: r.currency,
  resolvedAt: r.resolved_at ? new Date(r.resolved_at).toISOString() : null,
});

export interface ListCardTendersArgs {
  state?: CardTenderRow["state"] | undefined;
  limit: number;
  offset: number;
}

export async function listCardTenders(
  ctx: RouteContext,
  args: ListCardTendersArgs,
): Promise<CardTenderRow[]> {
  const state = args.state ?? null;
  const locs = permittedLocations(ctx);
  const rows = (await ctx.tx`
    select c.id, c.sale_id, c.tender_seq, c.approval_code, c.last4, c.state, c.void_reference,
      c.authorised_by, c.amount_minor, c.currency, c.resolved_at
    from card_tenders c
    join sales s on s.id = c.sale_id
    where (${state}::card_tender_state is null or c.state = ${state})
      and (${locs}::uuid[] is null or s.location_id = any(${locs}::uuid[]))
    order by c.created_at desc
    limit ${args.limit} offset ${args.offset}
  `) as unknown as CardTenderDbRow[];
  return rows.map(toRow);
}

/** A card sale or card refund of a shift, as the reconciliation sees it (T25). */
export interface ShiftCardTransaction extends PosCardTransaction {
  readonly source: "sale" | "refund";
}

/** Every card transaction a shift took. Refunds are negative, as on a bank report. */
export async function shiftCardTransactions(
  tx: TenantTx,
  shiftId: string,
): Promise<ShiftCardTransaction[]> {
  const rows = (await tx`
    select 'sale' as source, c.id, c.approval_code, c.last4, c.amount_minor::text as amount,
      c.state::text as state
    from card_tenders c
    join sales s on s.tenant_id = c.tenant_id and s.id = c.sale_id
    where s.shift_id = ${shiftId}
    union all
    select 'refund', t.id, t.card_reference, null, (-t.amount_minor)::text, 'approved'
    from sale_refund_tenders t
    join sale_returns r on r.tenant_id = t.tenant_id and r.id = t.return_id
    where r.shift_id = ${shiftId} and t.kind = 'card'
    order by 2
  `) as unknown as {
    source: "sale" | "refund";
    id: string;
    approval_code: string | null;
    last4: string | null;
    amount: string;
    state: PosCardTransaction["state"];
  }[];
  return rows.map((r) => ({
    source: r.source,
    ref: r.id,
    approvalCode: r.approval_code,
    last4: r.last4,
    amountMinor: BigInt(r.amount),
    state: r.state,
  }));
}

/**
 * Decide an `uncertain` tender from the back office (ADR-0011 §3). Returns false when
 * the terminal has already resolved it the other way; the tender is then unchanged.
 * The caller writes the audit entry.
 */
export async function settleUncertainCardTender(
  ctx: RouteContext,
  args: { cardTenderId: string; state: "approved" | "voided"; note: string },
): Promise<boolean> {
  const updated = (await ctx.tx`
    update card_tenders set state = ${args.state}, resolved_at = now(),
      resolved_by_user_id = ${ctx.userId ?? null},
      void_reference = case when ${args.state} = 'voided'
        then coalesce(void_reference, ${args.note}) else void_reference end
    where id = ${args.cardTenderId} and state = 'uncertain'
    returning id
  `) as unknown as unknown[];
  if (updated.length > 0) return true;
  const same = (await ctx.tx`
    select 1 from card_tenders where id = ${args.cardTenderId} and state = ${args.state}
  `) as unknown as unknown[];
  return same.length > 0;
}
