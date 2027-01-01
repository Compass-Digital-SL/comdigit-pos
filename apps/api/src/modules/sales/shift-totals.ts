import { EMPTY_SALES_TOTALS, type ShiftSalesTotals, type TenderTotal } from "@comdigit/core";
import type { TenantTx } from "../../db.js";

/**
 * A shift's sales and refund totals for its X/Z report (T25), aggregated in SQL. The
 * terminal folds the same figures sale by sale with `addSaleToTotals`.
 */
export async function shiftSalesTotals(tx: TenantTx, shiftId: string): Promise<ShiftSalesTotals> {
  const sales = (await tx`
    select count(*)::int as n, coalesce(sum(total_minor), 0)::text as gross,
      coalesce(sum(net_minor), 0)::text as net, coalesce(sum(tax_total_minor), 0)::text as tax,
      coalesce(sum(line_discount_minor + order_discount_minor), 0)::text as discount,
      coalesce(sum(cash_rounding_minor), 0)::text as rounding
    from sales where shift_id = ${shiftId}
  `) as unknown as {
    n: number;
    gross: string;
    net: string;
    tax: string;
    discount: string;
    rounding: string;
  }[];
  // A card voided on the machine took no money.
  const tenders = (await tx`
    select t.kind, count(*)::int as n, sum(t.amount_minor)::text as amount
    from sale_tenders t
    join sales s on s.tenant_id = t.tenant_id and s.id = t.sale_id
    left join card_tenders c
      on c.tenant_id = t.tenant_id and c.sale_id = t.sale_id and c.tender_seq = t.seq
    where s.shift_id = ${shiftId} and c.state is distinct from 'voided'
    group by t.kind order by t.kind
  `) as unknown as TenderRow[];
  const refundTenders = (await tx`
    select t.kind, count(*)::int as n, sum(t.amount_minor)::text as amount
    from sale_refund_tenders t
    join sale_returns r on r.tenant_id = t.tenant_id and r.id = t.return_id
    where r.shift_id = ${shiftId}
    group by t.kind order by t.kind
  `) as unknown as TenderRow[];
  const refunds = (await tx`
    select kind, count(*)::int as n, sum(refund_total_minor)::text as amount
    from sale_returns where shift_id = ${shiftId} group by kind
  `) as unknown as { kind: "return" | "reversal"; n: number; amount: string }[];

  const s = sales[0];
  const returns = refunds.find((r) => r.kind === "return");
  const reversals = refunds.find((r) => r.kind === "reversal");
  if (!s) return EMPTY_SALES_TOTALS;
  return {
    salesCount: s.n,
    grossMinor: BigInt(s.gross),
    netMinor: BigInt(s.net),
    taxMinor: BigInt(s.tax),
    discountMinor: BigInt(s.discount),
    cashRoundingMinor: BigInt(s.rounding),
    tenders: tenders.map(toTotal),
    refundTenders: refundTenders.map(toTotal),
    returnsCount: returns?.n ?? 0,
    returnsMinor: BigInt(returns?.amount ?? 0),
    reversalsCount: reversals?.n ?? 0,
    reversalsMinor: BigInt(reversals?.amount ?? 0),
  };
}

type TenderRow = { kind: TenderTotal["kind"]; n: number; amount: string };

const toTotal = (r: TenderRow): TenderTotal => ({
  kind: r.kind,
  count: r.n,
  amountMinor: BigInt(r.amount),
});
