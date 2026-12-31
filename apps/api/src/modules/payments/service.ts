import type { CardTenderRow } from "@comdigit/contracts";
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
