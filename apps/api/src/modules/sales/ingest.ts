import type {
  CardResolvePayload as CardResolvePayloadT,
  MovementInput,
  SaleCompletePayload as SaleCompletePayloadT,
  WireDiscount,
} from "@comdigit/contracts";
import { CardResolvePayload, SaleCompletePayload } from "@comdigit/contracts";
import {
  type Cart,
  type CartContext,
  type CartLineInput,
  cartTotals,
  creditWithinLimit,
  type Discount,
  MrpExceededError,
  money,
  saleCashMovements,
  type TaxRate,
} from "@comdigit/core";
import { enqueueOutbox } from "../../outbox.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record as auditRecord } from "../audit/index.js";
import { queueSerialConflict, recordMovements } from "../inventory/index.js";
import { linkToShift, postCash } from "../shifts/index.js";
import {
  type CommandHandler,
  type HandlerCtx,
  type HandlerRegistry,
  QuarantineError,
} from "../sync/index.js";

/**
 * Server-side ingestion of the `sale.complete` and `card.tender_uncertain_resolve`
 * commands (T23, sync-protocol §5). The handler runs inside the push processor's
 * tenant transaction, so a sale, its lines, its tenders, the stock movements, the
 * credit/loyalty ledger entries and the outbox events all commit atomically or not
 * at all. Totals are **recomputed** with `@comdigit/core` and any disagreement with
 * the terminal is flagged — never silently rewritten (sync-protocol §1.4). Invalid
 * payloads are quarantined, not dropped (C13). It is idempotent: a re-applied sale
 * id is a no-op that returns the original reference (C2).
 */

/** A RouteContext shim for the inventory/ledger helpers (device-authed, no RBAC). */
function asRoute(ctx: HandlerCtx): RouteContext {
  return { tx: ctx.tx, tenantId: ctx.tenantId, userId: ctx.userId } as unknown as RouteContext;
}

/** Map a wire discount (number minor units) to a core {@link Discount} (bigint). */
function toDiscount(w: WireDiscount | undefined, currency: string): Discount | undefined {
  if (!w) return undefined;
  if (w.kind === "percent") return { kind: "percent", ppm: w.ppm };
  return { kind: "amount", amount: money(w.amountMinor, currency) };
}

/** The base-unit quantity for a line's stock movement (falls back to the sold qty). */
function baseMilli(line: SaleCompletePayloadT["lines"][number]): number {
  return line.baseQtyMilli ?? line.qtyMilli;
}

/** Recompute the sale with the core engine, using the terminal's rate snapshot. */
function recompute(p: SaleCompletePayloadT): ReturnType<typeof cartTotals> {
  const lines: CartLineInput[] = p.lines.map((l): CartLineInput => {
    const lineDiscount = toDiscount(l.lineDiscount, p.currency);
    return {
      ...(l.lineId ? { lineId: l.lineId } : {}),
      categoryId: l.categoryId ?? null,
      productId: l.productId ?? null,
      unitPrice: money(l.unitPriceMinor, p.currency),
      qty: { milli: BigInt(l.qtyMilli) },
      taxClassId: l.taxClassId ?? null,
      ...(lineDiscount ? { lineDiscount } : {}),
      ...(l.mrpMinor != null ? { mrp: money(l.mrpMinor, p.currency) } : {}),
      ...(l.loyaltyEligible !== undefined ? { loyaltyEligible: l.loyaltyEligible } : {}),
    };
  });
  const orderDiscount = toDiscount(p.orderDiscount, p.currency);
  const cart: Cart = {
    currency: p.currency,
    lines,
    ...(orderDiscount ? { orderDiscount } : {}),
  };
  const taxRates: TaxRate[] = p.taxRates.map(
    (r): TaxRate => ({
      taxClassId: r.taxClassId,
      ppm: r.ppm,
      effectiveFrom: r.effectiveFrom,
      effectiveTo: r.effectiveTo,
    }),
  );
  const ctx: CartContext = {
    pricingMode: p.pricingMode,
    taxRates,
    at: Date.parse(p.occurredAt),
    rounding: "half-up",
    ...(p.cashRoundingStep ? { cashRoundingStep: p.cashRoundingStep } : {}),
  };
  return cartTotals(cart, ctx);
}

/**
 * Apply a `sale.complete` command. Validates, recomputes, writes the sale and all
 * its effects in one transaction, and returns the sale id with any non-fatal
 * flags. Throws {@link QuarantineError} for anything that cannot be applied as
 * sent (invalid payload, unknown variant, MRP breach) — the command is parked for
 * review, never dropped (C13).
 */
export const saleCompleteHandler: CommandHandler = async (ctx, cmd) => {
  const parsed = SaleCompletePayload.safeParse(cmd.payload);
  if (!parsed.success) {
    throw new QuarantineError(
      `invalid sale.complete payload: ${parsed.error.issues[0]?.message ?? "schema error"}`,
    );
  }
  const p = parsed.data;
  const flags: string[] = [];

  // Recompute with the shared engine; an MRP breach can never be ingested as sent.
  let computed: ReturnType<typeof cartTotals>;
  try {
    computed = recompute(p);
  } catch (err) {
    if (err instanceof MrpExceededError) {
      throw new QuarantineError(
        `mrp_exceeded on line ${err.lineIndex}: unit ${err.finalUnitPrice.minor} > MRP ${err.mrp.minor}`,
      );
    }
    throw err;
  }

  // Flag (never rewrite) a disagreement between the terminal and the recompute.
  // Compare the grand total (pre cash-rounding) and the tax — both tender-
  // independent. The *payable* is total ± cash rounding, and the core applies cash
  // rounding to `payable` unconditionally whereas the terminal rounds only when a
  // cash tender is present (`settle`); comparing payable would false-flag every
  // non-cash sale whenever a cash-rounding step is configured.
  if (
    computed.total.minor !== BigInt(p.totals.totalMinor) ||
    computed.taxTotal.minor !== BigInt(p.totals.taxTotalMinor)
  ) {
    flags.push("total_mismatch");
  }

  // Look-alike duplicate (C3): same terminal, same total, < 60 s apart, different id.
  const lookAlike = (await ctx.tx`
    select 1 from sales
    where terminal_id = ${p.terminalId}
      and total_minor = ${p.totals.totalMinor}
      and id <> ${p.saleId}
      and abs(extract(epoch from (occurred_at - ${p.occurredAt}::timestamptz))) < 60
    limit 1
  `) as unknown as unknown[];
  if (lookAlike.length > 0) flags.push("possible_duplicate");

  // Receipt gap (server-side): a jump ahead of the last seen receipt seq.
  const maxSeqRows = (await ctx.tx`
    select max(receipt_seq)::int as max_seq from sales where terminal_id = ${p.terminalId}
  `) as unknown as { max_seq: number | null }[];
  const maxSeq = maxSeqRows[0]?.max_seq ?? null;
  if (maxSeq !== null && p.receiptSeq > maxSeq + 1) flags.push("receipt_gap");

  // Credit over-limit (C8): flagged after sync, never blocked here (the terminal
  // decides offline; the server records the overage for the back office). Sum all
  // `account` tenders — a sale may settle on account across more than one.
  const creditMinor = p.tenders.reduce(
    (acc, tend) => (tend.kind === "account" ? acc + BigInt(tend.amountMinor) : acc),
    0n,
  );
  if (
    creditMinor > 0n &&
    p.availableCreditMinor !== undefined &&
    !creditWithinLimit({
      amountMinor: creditMinor,
      availableCreditMinor: BigInt(p.availableCreditMinor),
    })
  ) {
    flags.push("credit_over_limit");
  }

  // The shift, and with it the business date (C12: never the terminal's clock).
  const shift = await linkToShift(ctx.tx, p);
  flags.push(...shift.flags);

  // Idempotent insert of the sale header with the terminal's declared totals
  // (what the customer paid — never silently changed). A conflict means the sale
  // was already ingested: return the original reference and do nothing (C2).
  const t = p.totals;
  const inserted = (await ctx.tx`
    insert into sales (
      id, tenant_id, terminal_id, location_id, receipt_no, receipt_seq, channel, status,
      business_date, shift_id, occurred_at, currency, pricing_mode,
      subtotal_minor, line_discount_minor, order_discount_minor, net_minor, tax_total_minor,
      total_minor, cash_rounding_minor, payable_minor, change_minor, loyalty_earned, loyalty_redeemed,
      customer_id, customer_name, command_id, flags
    ) values (
      ${p.saleId}, nullif(current_setting('app.tenant_id', true), '')::uuid, ${p.terminalId}, ${p.locationId},
      ${p.receiptNo}, ${p.receiptSeq}, ${p.channel}, 'completed',
      ${shift.businessDate}, ${shift.shiftId}, ${p.occurredAt}, ${p.currency}, ${p.pricingMode},
      ${t.subtotalMinor}, ${t.lineDiscountMinor}, ${t.orderDiscountMinor}, ${t.netMinor}, ${t.taxTotalMinor},
      ${t.totalMinor}, ${t.cashRoundingMinor}, ${t.payableMinor}, ${t.changeMinor}, ${t.loyaltyEarned}, ${t.loyaltyRedeemed},
      ${p.customerId ?? null}, ${p.customerName ?? null}, ${cmd.commandId}, ${ctx.tx.json(flags)}
    )
    on conflict (tenant_id, id) do nothing
    returning id
  `) as unknown as { id: string }[];

  if (inserted.length === 0) {
    // Already ingested — idempotent replay (C2).
    return { serverRef: p.saleId, flags: ["duplicate"] };
  }

  // Lines: store the server-recomputed splits joined with the line inputs.
  for (const [i, line] of p.lines.entries()) {
    const c = computed.lines[i];
    if (!c) continue;
    await ctx.tx`
      insert into sale_lines (
        tenant_id, sale_id, line_no, variant_id, product_id, category_id, name, unit_id,
        qty_milli, unit_price_minor, line_discount_minor, order_discount_share_minor,
        tax_class_id, tax_ppm, net_minor, tax_minor, gross_minor, mrp_minor, batch, serials
      ) values (
        nullif(current_setting('app.tenant_id', true), '')::uuid, ${p.saleId}, ${i + 1}, ${line.variantId},
        ${line.productId ?? null}, ${line.categoryId ?? null}, ${line.name ?? null}, ${line.unitId ?? null},
        ${line.qtyMilli}::numeric / 1000, ${line.unitPriceMinor}, ${Number(c.lineDiscount.minor)}, ${Number(c.orderDiscountShare.minor)},
        ${line.taxClassId ?? null}, ${c.taxPpm}, ${Number(c.net.minor)}, ${Number(c.tax.minor)}, ${Number(c.gross.minor)},
        ${line.mrpMinor ?? null}, ${ctx.tx.json(line.batch ?? [])}, ${ctx.tx.json(line.serials ?? [])}
      )
    `;
  }

  // Tenders (+ card safeguards, + credit/loyalty ledgers).
  await writeTenders(ctx, p, flags);

  // Drawer cash (T25): everything tendered in cash, less the change handed back.
  const cashTendered = p.tenders.reduce(
    (acc, tend) => (tend.kind === "cash" ? acc + BigInt(tend.amountMinor) : acc),
    0n,
  );
  await postCash(
    ctx.tx,
    {
      shiftId: shift.shiftId,
      terminalId: p.terminalId,
      locationId: p.locationId,
      businessDate: shift.businessDate,
      currency: p.currency,
      commandId: cmd.commandId,
      occurredAt: p.occurredAt,
      saleId: p.saleId,
    },
    saleCashMovements(cashTendered, BigInt(Math.max(0, t.changeMinor))),
  );

  // Stock movements (sale → negative), one per batch draw where batched (C6 FEFO is
  // recorded as sent; server re-allocation of exhausted batches is a later follow-up).
  const movements: MovementInput[] = [];
  for (const line of p.lines) {
    if (line.batch && line.batch.length > 0) {
      for (const draw of line.batch) {
        movements.push({
          variantId: line.variantId,
          locationId: p.locationId,
          qtyMilli: -draw.qtyMilli,
          reason: "sale",
          batchId: draw.batchId,
          refType: "sale",
          refId: p.saleId,
        });
      }
    } else {
      movements.push({
        variantId: line.variantId,
        locationId: p.locationId,
        qtyMilli: -baseMilli(line),
        reason: "sale",
        refType: "sale",
        refId: p.saleId,
      });
    }
  }
  const results = await recordMovements(asRoute(ctx), movements);
  if (results.some((r) => r.negative)) flags.push("negative_stock");

  // Serials (C5): mark sold; a serial already sold offline queues a conflict.
  await applySerials(ctx, p, flags);

  // Keep the final flag set on the sale row (recompute/duplicate detection above).
  if (flags.length > 0) {
    await ctx.tx`update sales set flags = ${ctx.tx.json(dedupe(flags))}, updated_at = now() where id = ${p.saleId}`;
  }

  // Audit the sensitive outcomes (security.md): a flagged mismatch/overage, and
  // any manager override that authorised a card tender without evidence (a
  // sensitive override per CLAUDE.md §Security — recorded even if the terminal
  // did not already log it).
  if (
    flags.includes("total_mismatch") ||
    flags.includes("credit_over_limit") ||
    flags.includes("card_override")
  ) {
    await auditRecord(ctx.tx, ctx.tenantId, {
      action: "sales.ingest.flagged",
      entityType: "sale",
      entityId: p.saleId,
      terminalId: p.terminalId,
      reason: dedupe(flags).join(","),
    });
  }

  // Outbox events (dashboard, receipts) — delivered at-least-once by the worker.
  await enqueueOutbox(ctx.tx, "sale.completed", {
    saleId: p.saleId,
    terminalId: p.terminalId,
    locationId: p.locationId,
    receiptNo: p.receiptNo,
    totalMinor: t.totalMinor,
    payableMinor: t.payableMinor,
    flags: dedupe(flags),
  });

  return { serverRef: p.saleId, flags: dedupe(flags) };
};

/** Write the sale's tenders, card safeguards and credit/loyalty ledger entries. */
async function writeTenders(
  ctx: HandlerCtx,
  p: SaleCompletePayloadT,
  flags: string[],
): Promise<void> {
  for (const [i, tender] of p.tenders.entries()) {
    const seq = i + 1;
    await ctx.tx`
      insert into sale_tenders (tenant_id, sale_id, seq, kind, amount_minor, currency, points_redeemed, customer_id, meta)
      values (
        nullif(current_setting('app.tenant_id', true), '')::uuid, ${p.saleId}, ${seq}, ${tender.kind},
        ${tender.amountMinor}, ${p.currency}, ${tender.pointsRedeemed ?? null}, ${tender.customerId ?? null}, '{}'::jsonb
      )
    `;

    if (tender.kind === "card" && tender.card) {
      const card = tender.card;
      await ctx.tx`
        insert into card_tenders (tenant_id, sale_id, tender_seq, approval_code, last4, state, void_reference, authorised_by, amount_minor, currency)
        values (
          nullif(current_setting('app.tenant_id', true), '')::uuid, ${p.saleId}, ${seq}, ${card.approvalCode ?? null},
          ${card.last4 ?? null}, ${card.state}, ${card.voidReference ?? null}, ${card.authorisedBy ?? null}, ${tender.amountMinor}, ${p.currency}
        )
      `;
      if (card.state === "uncertain") flags.push("card_uncertain");
      if (card.authorisedBy) flags.push("card_override");
    }

    if (tender.kind === "account" && tender.customerId) {
      // Credit sale (C8): the customer now owes this amount (positive debit).
      await ctx.tx`
        insert into customer_credit_ledger (tenant_id, customer_id, sale_id, amount_minor, currency, reason)
        values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${tender.customerId}, ${p.saleId}, ${tender.amountMinor}, ${p.currency}, 'sale')
      `;
    }

    if (tender.kind === "loyalty" && tender.customerId && tender.pointsRedeemed) {
      // Redemption (C9): points leave the balance (negative).
      await ctx.tx`
        insert into loyalty_ledger (tenant_id, customer_id, sale_id, points, reason)
        values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${tender.customerId}, ${p.saleId}, ${-tender.pointsRedeemed}, 'redeem')
      `;
    }
  }

  // Loyalty earn (C9): the points the sale earned (programme calc is the terminal's;
  // T32 owns the earn rules and will recompute/verify).
  if (p.customerId && p.totals.loyaltyEarned > 0) {
    await ctx.tx`
      insert into loyalty_ledger (tenant_id, customer_id, sale_id, points, reason)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${p.customerId}, ${p.saleId}, ${p.totals.loyaltyEarned}, 'earn')
    `;
  }
}

/** Mark captured serials sold; a serial already sold offline queues a conflict (C5). */
async function applySerials(
  ctx: HandlerCtx,
  p: SaleCompletePayloadT,
  flags: string[],
): Promise<void> {
  for (const line of p.lines) {
    for (const cap of line.serials ?? []) {
      const sold = (await ctx.tx`
        update serials set status = 'sold', sale_id = ${p.saleId}, customer_id = ${p.customerId ?? null},
          customer_name = ${p.customerName ?? null}, sold_at = ${p.occurredAt}, updated_at = now()
        where serial = ${cap.value} and status <> 'sold'
        returning id
      `) as unknown as { id: string }[];
      if (sold.length === 0) {
        // Either unknown to the server, or already sold. Only an existing-but-sold
        // serial is a double-sale conflict (C5); an unknown serial just rides on the line.
        const existing = (await ctx.tx`
          select id, status from serials where serial = ${cap.value}
        `) as unknown as { id: string; status: string }[];
        if (existing[0]?.status === "sold") {
          await queueSerialConflict(asRoute(ctx), {
            serial: cap.value,
            serialId: existing[0].id,
            reason: `sold offline on two terminals (sale ${p.saleId})`,
            details: { saleId: p.saleId, terminalId: p.terminalId },
          });
          if (!flags.includes("serial_conflict")) flags.push("serial_conflict");
        }
      }
    }
  }
}

/** The `card.tender_uncertain_resolve` handler (ADR-0011 §3): approve or void. */
export const cardResolveHandler: CommandHandler = async (ctx, cmd) => {
  const parsed = CardResolvePayload.safeParse(cmd.payload);
  if (!parsed.success) {
    throw new QuarantineError(
      `invalid card resolve payload: ${parsed.error.issues[0]?.message ?? "schema error"}`,
    );
  }
  const p: CardResolvePayloadT = parsed.data;
  const state = p.resolution === "approved" ? "approved" : "voided";
  const rows = (await ctx.tx`
    update card_tenders set state = ${state},
      approval_code = coalesce(${p.approvalCode ?? null}, approval_code),
      last4 = coalesce(${p.last4 ?? null}, last4),
      void_reference = coalesce(${p.voidReference ?? null}, void_reference),
      resolved_at = now(), updated_at = now()
    where sale_id = ${p.saleId} and tender_seq = ${p.tenderSeq} and state = 'uncertain'
    returning id
  `) as unknown as { id: string }[];
  if (rows.length === 0) {
    // Nothing uncertain to resolve (already resolved, or unknown) — idempotent.
    return { serverRef: p.saleId, flags: ["card_resolve_noop"] };
  }
  await auditRecord(ctx.tx, ctx.tenantId, {
    action: "payments.card_tender.resolved",
    entityType: "sale",
    entityId: p.saleId,
    reason: p.resolution,
  });
  return { serverRef: p.saleId, flags: [] };
};

function dedupe(flags: string[]): string[] {
  return [...new Set(flags)];
}

/** Register the T23 command handlers on a registry (the live server + tests). */
export function registerSalesHandlers(registry: HandlerRegistry): HandlerRegistry {
  registry.register("sale.complete", saleCompleteHandler);
  registry.register("card.tender_uncertain_resolve", cardResolveHandler);
  return registry;
}
