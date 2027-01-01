import type {
  MovementInput,
  ReturnCompletePayload as ReturnCompletePayloadT,
  SaleReversePayload as SaleReversePayloadT,
} from "@comdigit/contracts";
import { ReturnCompletePayload, SaleReversePayload } from "@comdigit/contracts";
import { cashMovement, checkReturnQty, prorateRefund, validateRefundTender } from "@comdigit/core";
import { enqueueOutbox } from "../../outbox.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record as auditRecord } from "../audit/index.js";
import { recordMovements } from "../inventory/index.js";
import { linkToShift, postCash, type ShiftLink } from "../shifts/index.js";
import {
  type CommandHandler,
  type HandlerCtx,
  type HandlerRegistry,
  QuarantineError,
} from "../sync/index.js";

/**
 * Server-side ingestion of the `sale.reverse` and `return.complete` commands (T24,
 * sync-protocol §5, C11). Each runs inside the push processor's tenant transaction,
 * so the return header, its lines, the refund tenders, the stock restock, the serial
 * state changes, the credit/loyalty reversals and the outbox events commit atomically
 * or not at all. A correction is always a **new linked transaction** — the original
 * sale is never rewritten beyond flipping its `status` to `reversed` on a full
 * reversal (data-model.md). Invalid or over-returning payloads are quarantined, not
 * dropped (C13). Both are idempotent: a re-applied correction id is a no-op that
 * returns the original reference (C2).
 */

/** A RouteContext shim for the inventory/ledger helpers (device-authed, no RBAC). */
function asRoute(ctx: HandlerCtx): RouteContext {
  return { tx: ctx.tx, tenantId: ctx.tenantId, userId: ctx.userId } as unknown as RouteContext;
}

interface SaleHeadRow {
  id: string;
  status: string;
  terminal_id: string;
  currency: string;
  loyalty_earned: number;
  loyalty_redeemed: number;
  customer_id: string | null;
}

/**
 * Validate every refund tender up front so a bad one quarantines the whole command
 * with **no** partial writes (the push runs in one transaction; a QuarantineError is
 * caught, not rolled back). Mirrors the T23 ingest rule: validate, then write.
 */
function validateRefunds(refunds: ReturnCompletePayloadT["refunds"]): void {
  for (const [i, r] of refunds.entries()) {
    const check = validateRefundTender({
      kind: r.kind,
      amountMinor: BigInt(r.amountMinor),
      cardReference: r.cardReference,
    });
    if (!check.ok) throw new QuarantineError(`refund tender ${i + 1}: ${check.reason}`);
  }
}

interface SaleLineRow {
  line_no: number;
  variant_id: string;
  product_id: string | null;
  name: string | null;
  qty_milli: string;
  net_minor: string;
  tax_minor: string;
  gross_minor: string;
  batch: unknown;
  serials: unknown;
}

function dedupe(flags: string[]): string[] {
  return [...new Set(flags)];
}

/** Write the refund tenders of a correction; a card refund must carry a reference. */
async function writeRefunds(
  ctx: HandlerCtx,
  returnId: string,
  currency: string,
  refunds: ReturnCompletePayloadT["refunds"],
): Promise<bigint> {
  let total = 0n;
  for (const [i, r] of refunds.entries()) {
    const check = validateRefundTender({
      kind: r.kind,
      amountMinor: BigInt(r.amountMinor),
      cardReference: r.cardReference,
    });
    if (!check.ok) throw new QuarantineError(`refund tender ${i + 1}: ${check.reason}`);
    await ctx.tx`
      insert into sale_refund_tenders (tenant_id, return_id, seq, kind, amount_minor, currency, card_reference, points_refunded, customer_id)
      values (
        nullif(current_setting('app.tenant_id', true), '')::uuid, ${returnId}, ${i + 1}, ${r.kind},
        ${r.amountMinor}, ${currency}, ${r.cardReference ?? null}, ${r.pointsRefunded ?? null}, ${r.customerId ?? null}
      )
    `;
    total += BigInt(r.amountMinor);

    // A store-credit (account) refund credits the customer's ledger (they owe less).
    if (r.kind === "account" && r.customerId) {
      await ctx.tx`
        insert into customer_credit_ledger (tenant_id, customer_id, sale_id, amount_minor, currency, reason)
        values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${r.customerId}, null, ${-r.amountMinor}, ${currency}, 'reversal')
      `;
    }
    // A loyalty refund hands points back to the customer.
    if (r.kind === "loyalty" && r.customerId && r.pointsRefunded) {
      await ctx.tx`
        insert into loyalty_ledger (tenant_id, customer_id, sale_id, points, reason)
        values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${r.customerId}, null, ${r.pointsRefunded}, 'reversal')
      `;
    }
  }
  return total;
}

/** Take a cash refund out of the drawer of the shift that paid it (T25). */
async function postCashRefund(
  ctx: HandlerCtx,
  commandId: string,
  shift: ShiftLink,
  p: ReturnCompletePayloadT | SaleReversePayloadT,
): Promise<void> {
  const cash = p.refunds.reduce(
    (acc, r) => (r.kind === "cash" ? acc + BigInt(r.amountMinor) : acc),
    0n,
  );
  if (cash === 0n) return;
  await postCash(
    ctx.tx,
    {
      shiftId: shift.shiftId,
      terminalId: p.terminalId,
      locationId: p.locationId,
      businessDate: shift.businessDate,
      currency: p.currency,
      commandId,
      occurredAt: p.occurredAt,
      returnId: p.saleId,
      reason: p.reason,
      authorisedBy: p.authorisedBy,
    },
    [cashMovement("refund", cash)],
  );
}

/** Restock (or write off) one returned line and apply its serial dispositions. */
async function restockLine(
  ctx: HandlerCtx,
  args: {
    locationId: string;
    variantId: string;
    disposition: "restock" | "writeoff";
    qtyMilli: number;
    baseQtyMilli?: number | undefined;
    batch?: { batchId: string; qtyMilli: number }[] | undefined;
    serials?: { value: string; disposition: "returned" | "rma" | "written_off" }[] | undefined;
    reason: "return" | "reversal";
    refId: string;
  },
): Promise<void> {
  const base = args.baseQtyMilli ?? args.qtyMilli;
  // Writeoff: the goods do not go back to sellable stock (damaged) — no positive
  // movement. Restock: put the stock back to the exact batches it was sold from.
  if (args.disposition === "restock") {
    const movements: MovementInput[] = [];
    if (args.batch && args.batch.length > 0) {
      for (const draw of args.batch) {
        movements.push({
          variantId: args.variantId,
          locationId: args.locationId,
          qtyMilli: draw.qtyMilli,
          reason: args.reason,
          batchId: draw.batchId,
          refType: "sale_return",
          refId: args.refId,
        });
      }
    } else {
      movements.push({
        variantId: args.variantId,
        locationId: args.locationId,
        qtyMilli: base,
        reason: args.reason,
        refType: "sale_return",
        refId: args.refId,
      });
    }
    if (movements.length > 0) await recordMovements(asRoute(ctx), movements);
  }

  // Serials: returned to stock, sent for RMA, or written off (damaged).
  for (const s of args.serials ?? []) {
    await ctx.tx`
      update serials set status = ${s.disposition}, updated_at = now()
      where serial = ${s.value}
    `;
  }
}

/** Apply a `sale.reverse` command: a full reversal of a completed sale. */
export const saleReverseHandler: CommandHandler = async (ctx, cmd) => {
  const parsed = SaleReversePayload.safeParse(cmd.payload);
  if (!parsed.success) {
    throw new QuarantineError(
      `invalid sale.reverse payload: ${parsed.error.issues[0]?.message ?? "schema error"}`,
    );
  }
  const p: SaleReversePayloadT = parsed.data;
  const flags: string[] = [];

  // Validate first, write second: a QuarantineError is caught (not rolled back), so
  // nothing below the validation may run before every check has passed (C13).
  const heads = (await ctx.tx`
    select id, status, terminal_id, currency, loyalty_earned, loyalty_redeemed, customer_id
    from sales where id = ${p.originalSaleId}
  `) as unknown as SaleHeadRow[];
  const head = heads[0];
  if (!head) throw new QuarantineError(`sale.reverse: unknown sale ${p.originalSaleId}`);
  // C11: reversing another terminal's sale offline needs a manual reference.
  if (p.terminalId !== head.terminal_id && !p.offlineReference) {
    throw new QuarantineError("sale.reverse: cross-terminal reversal needs a reference (C11)");
  }
  validateRefunds(p.refunds);
  // A reversal restocks and un-reverses the whole sale, so it may only undo a clean
  // completed sale: if the sale already has a return against it, reversing would
  // double-restock and double-reverse loyalty/credit. Block it (the return must be
  // undone/handled first). Exclude this reversal's own id for idempotent replays.
  const priorReturns = (await ctx.tx`
    select 1 from sale_return_lines rl
    join sale_returns r on r.id = rl.return_id
    where r.original_sale_id = ${p.originalSaleId} and r.id <> ${p.saleId}
    limit 1
  `) as unknown as { "?column?": number }[];
  if (priorReturns.length > 0) {
    throw new QuarantineError(
      `sale.reverse: sale ${p.originalSaleId} already has a return; reverse is blocked`,
    );
  }
  if (head.status === "reversed") flags.push("already_reversed");

  const shift = await linkToShift(ctx.tx, p);
  flags.push(...shift.flags);

  // Idempotent insert of the reversal header (C2). A conflict = already reversed.
  const inserted = (await ctx.tx`
    insert into sale_returns (
      id, tenant_id, original_sale_id, kind, blind, terminal_id, location_id, reason,
      business_date, shift_id, occurred_at, currency, authorised_by, command_id, offline_reference, flags
    ) values (
      ${p.saleId}, nullif(current_setting('app.tenant_id', true), '')::uuid, ${p.originalSaleId}, 'reversal', false,
      ${p.terminalId}, ${p.locationId}, ${p.reason}, ${shift.businessDate}, ${shift.shiftId}, ${p.occurredAt}, ${p.currency},
      ${p.authorisedBy ?? null}, ${cmd.commandId}, ${p.offlineReference ?? null}, ${ctx.tx.json(flags)}
    )
    on conflict (tenant_id, id) do nothing
    returning id
  `) as unknown as { id: string }[];
  if (inserted.length === 0) return { serverRef: p.saleId, flags: ["duplicate"] };

  const lines = (await ctx.tx`
    select line_no, variant_id, product_id, name, (qty_milli * 1000)::bigint as qty_milli,
      net_minor, tax_minor, gross_minor, batch, serials
    from sale_lines where sale_id = ${p.originalSaleId} order by line_no asc
  `) as unknown as SaleLineRow[];

  // Reverse every line in full: restock to the exact batches and serials it was sold
  // from, and mirror the line money onto the return.
  for (const l of lines) {
    await ctx.tx`
      insert into sale_return_lines (
        tenant_id, return_id, sale_line_no, variant_id, product_id, name, qty_milli,
        disposition, net_minor, tax_minor, gross_minor, batch, serials
      ) values (
        nullif(current_setting('app.tenant_id', true), '')::uuid, ${p.saleId}, ${l.line_no}, ${l.variant_id},
        ${l.product_id}, ${l.name}, ${l.qty_milli}::numeric / 1000, 'restock',
        ${l.net_minor}, ${l.tax_minor}, ${l.gross_minor}, ${ctx.tx.json((l.batch ?? []) as never)}, ${ctx.tx.json((l.serials ?? []) as never)}
      )
    `;
    await restockLine(ctx, {
      locationId: p.locationId,
      variantId: l.variant_id,
      disposition: "restock",
      qtyMilli: Number(l.qty_milli),
      batch: normaliseBatch(l.batch),
      serials: normaliseSerials(l.serials, "returned"),
      reason: "reversal",
      refId: p.saleId,
    });
  }

  // Reverse the credit/loyalty ledgers: the earned points come off, redeemed points
  // go back, and credit sales are un-owed. Keyed by the original customer (no FK).
  if (head.customer_id) {
    if (head.loyalty_earned > 0) {
      await ctx.tx`
        insert into loyalty_ledger (tenant_id, customer_id, sale_id, points, reason)
        values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${head.customer_id}, ${p.originalSaleId}, ${-head.loyalty_earned}, 'reversal')
      `;
    }
    if (head.loyalty_redeemed > 0) {
      await ctx.tx`
        insert into loyalty_ledger (tenant_id, customer_id, sale_id, points, reason)
        values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${head.customer_id}, ${p.originalSaleId}, ${head.loyalty_redeemed}, 'reversal')
      `;
    }
  }
  const creditReversed = await reverseCreditForSale(ctx, p.originalSaleId, p.currency);

  // Refund the money back (cash out of drawer; card refund needs a reference).
  const refundTotal = await writeRefunds(ctx, p.saleId, p.currency, p.refunds);
  await postCashRefund(ctx, cmd.commandId, shift, p);

  await ctx.tx`
    update sale_returns set refund_total_minor = ${refundTotal.toString()}, loyalty_reversed = ${head.loyalty_earned},
      credit_reversed_minor = ${creditReversed.toString()}, flags = ${ctx.tx.json(dedupe(flags))}, updated_at = now()
    where id = ${p.saleId}
  `;
  // Mark the original reversed (status flag only — never a financial rewrite).
  await ctx.tx`update sales set status = 'reversed', updated_at = now() where id = ${p.originalSaleId} and status <> 'reversed'`;

  await auditRecord(ctx.tx, ctx.tenantId, {
    action: "sales.reverse",
    entityType: "sale",
    entityId: p.originalSaleId,
    terminalId: p.terminalId,
    reason: p.authorisedBy ? `override:${p.authorisedBy}; ${p.reason}` : p.reason,
  });
  await enqueueOutbox(ctx.tx, "sale.reversed", {
    returnId: p.saleId,
    originalSaleId: p.originalSaleId,
    terminalId: p.terminalId,
    refundTotalMinor: Number(refundTotal),
  });
  return { serverRef: p.saleId, flags: dedupe(flags) };
};

/** Apply a `return.complete` command: a (possibly partial) return of a sale. */
export const returnCompleteHandler: CommandHandler = async (ctx, cmd) => {
  const parsed = ReturnCompletePayload.safeParse(cmd.payload);
  if (!parsed.success) {
    throw new QuarantineError(
      `invalid return.complete payload: ${parsed.error.issues[0]?.message ?? "schema error"}`,
    );
  }
  const p: ReturnCompletePayloadT = parsed.data;
  const flags: string[] = [];
  if (p.blind) flags.push("blind_return");

  // --- Validate everything before writing anything (a QuarantineError is caught,
  // not rolled back, so a partial write would survive — C13). ------------------

  // Original sale lines (when not blind), indexed by line number.
  const origLines = new Map<number, SaleLineRow>();
  if (!p.blind && p.originalSaleId) {
    const rows = (await ctx.tx`
      select line_no, variant_id, product_id, name, (qty_milli * 1000)::bigint as qty_milli,
        net_minor, tax_minor, gross_minor, batch, serials
      from sale_lines where sale_id = ${p.originalSaleId}
    `) as unknown as SaleLineRow[];
    for (const r of rows) origLines.set(Number(r.line_no), r);
    if (rows.length === 0) {
      throw new QuarantineError(`return.complete: unknown sale ${p.originalSaleId}`);
    }
  }

  /** One return line, validated and priced, ready to write. */
  interface PlannedLine {
    readonly input: ReturnCompletePayloadT["lines"][number];
    readonly netMinor: bigint;
    readonly taxMinor: bigint;
    readonly grossMinor: bigint;
  }
  const planned: PlannedLine[] = [];

  for (const line of p.lines) {
    let netMinor = 0n;
    let taxMinor = 0n;
    let grossMinor = 0n;

    if (!p.blind && line.saleLineNo !== undefined) {
      const orig = origLines.get(line.saleLineNo);
      if (!orig) throw new QuarantineError(`return.complete: unknown line ${line.saleLineNo}`);
      // Quantity limit (AC #1): requested + all prior returns must not exceed sold.
      // Prior refunded money is summed from the persisted return lines (exact — not
      // re-derived), so a run of partial returns refunds the original with no drift.
      const priorRows = (await ctx.tx`
        select
          coalesce(sum(rl.qty_milli * 1000), 0)::bigint as returned,
          coalesce(sum(rl.net_minor), 0)::bigint as net,
          coalesce(sum(rl.tax_minor), 0)::bigint as tax,
          coalesce(sum(rl.gross_minor), 0)::bigint as gross
        from sale_return_lines rl
        join sale_returns r on r.id = rl.return_id
        where r.original_sale_id = ${p.originalSaleId ?? null} and rl.sale_line_no = ${line.saleLineNo}
          and rl.return_id <> ${p.saleId}
      `) as unknown as { returned: string; net: string; tax: string; gross: string }[];
      const prior = priorRows[0];
      const alreadyReturned = BigInt(prior?.returned ?? "0");
      const soldQtyMilli = BigInt(orig.qty_milli);
      const check = checkReturnQty(BigInt(line.qtyMilli), {
        soldQtyMilli,
        returnedQtyMilli: alreadyReturned,
      });
      if (!check.ok) {
        throw new QuarantineError(
          `return.complete: line ${line.saleLineNo} ${check.reason} (sold ${soldQtyMilli}, already ${alreadyReturned}, requested ${line.qtyMilli})`,
        );
      }
      // Refund amounts prorated from what is still refundable on the line.
      const remainingQty = soldQtyMilli - alreadyReturned;
      const amounts = prorateRefund({
        remaining: {
          netMinor: BigInt(orig.net_minor) - BigInt(prior?.net ?? "0"),
          taxMinor: BigInt(orig.tax_minor) - BigInt(prior?.tax ?? "0"),
          grossMinor: BigInt(orig.gross_minor) - BigInt(prior?.gross ?? "0"),
        },
        remainingQtyMilli: remainingQty,
        requestedQtyMilli: BigInt(line.qtyMilli),
        currency: p.currency,
      });
      netMinor = amounts.netMinor;
      taxMinor = amounts.taxMinor;
      grossMinor = amounts.grossMinor;
    }
    planned.push({ input: line, netMinor, taxMinor, grossMinor });
  }
  validateRefunds(p.refunds);

  const shift = await linkToShift(ctx.tx, p);
  flags.push(...shift.flags);

  // --- Write: idempotent header first (conflict = already applied, C2) --------
  const inserted = (await ctx.tx`
    insert into sale_returns (
      id, tenant_id, original_sale_id, kind, blind, terminal_id, location_id, reason,
      business_date, shift_id, occurred_at, currency, authorised_by, command_id, flags
    ) values (
      ${p.saleId}, nullif(current_setting('app.tenant_id', true), '')::uuid, ${p.originalSaleId ?? null}, 'return', ${p.blind},
      ${p.terminalId}, ${p.locationId}, ${p.reason}, ${shift.businessDate}, ${shift.shiftId}, ${p.occurredAt}, ${p.currency},
      ${p.authorisedBy ?? null}, ${cmd.commandId}, ${ctx.tx.json(flags)}
    )
    on conflict (tenant_id, id) do nothing
    returning id
  `) as unknown as { id: string }[];
  if (inserted.length === 0) return { serverRef: p.saleId, flags: ["duplicate"] };

  for (const { input: line, netMinor, taxMinor, grossMinor } of planned) {
    await ctx.tx`
      insert into sale_return_lines (
        tenant_id, return_id, sale_line_no, variant_id, product_id, name, qty_milli,
        disposition, writeoff_reason, net_minor, tax_minor, gross_minor, batch, serials
      ) values (
        nullif(current_setting('app.tenant_id', true), '')::uuid, ${p.saleId}, ${line.saleLineNo ?? null}, ${line.variantId},
        ${line.productId ?? null}, ${line.name ?? null}, ${line.qtyMilli}::numeric / 1000,
        ${line.disposition}, ${line.writeoffReason ?? null}, ${netMinor.toString()}, ${taxMinor.toString()}, ${grossMinor.toString()},
        ${ctx.tx.json((line.batch ?? []) as never)}, ${ctx.tx.json((line.serials ?? []) as never)}
      )
    `;
    await restockLine(ctx, {
      locationId: p.locationId,
      variantId: line.variantId,
      disposition: line.disposition,
      qtyMilli: line.qtyMilli,
      baseQtyMilli: line.baseQtyMilli,
      batch: line.batch?.map((b) => ({ batchId: b.batchId, qtyMilli: b.qtyMilli })),
      serials: line.serials?.map((s) => ({ value: s.value, disposition: s.disposition })),
      reason: "return",
      refId: p.saleId,
    });
  }

  // Reverse earned loyalty proportionally (the POS computed the points).
  if (p.customerId && p.loyaltyReversed > 0) {
    await ctx.tx`
      insert into loyalty_ledger (tenant_id, customer_id, sale_id, points, reason)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${p.customerId}, ${p.originalSaleId ?? null}, ${-p.loyaltyReversed}, 'reversal')
    `;
  }

  const refundTotal = await writeRefunds(ctx, p.saleId, p.currency, p.refunds);
  await postCashRefund(ctx, cmd.commandId, shift, p);
  await ctx.tx`
    update sale_returns set refund_total_minor = ${refundTotal.toString()}, loyalty_reversed = ${p.loyaltyReversed},
      flags = ${ctx.tx.json(dedupe(flags))}, updated_at = now()
    where id = ${p.saleId}
  `;

  await auditRecord(ctx.tx, ctx.tenantId, {
    action: "sales.return",
    entityType: "sale_return",
    entityId: p.saleId,
    terminalId: p.terminalId,
    reason: p.authorisedBy ? `override:${p.authorisedBy}; ${p.reason}` : p.reason,
  });
  await enqueueOutbox(ctx.tx, "sale.returned", {
    returnId: p.saleId,
    originalSaleId: p.originalSaleId ?? null,
    terminalId: p.terminalId,
    refundTotalMinor: Number(refundTotal),
  });
  return { serverRef: p.saleId, flags: dedupe(flags) };
};

/** Reverse the account (credit) debits of a sale; returns the total reversed (minor). */
async function reverseCreditForSale(
  ctx: HandlerCtx,
  saleId: string,
  currency: string,
): Promise<bigint> {
  const rows = (await ctx.tx`
    select amount_minor, customer_id from sale_tenders
    where sale_id = ${saleId} and kind = 'account' and customer_id is not null
  `) as unknown as { amount_minor: string; customer_id: string }[];
  let total = 0n;
  for (const r of rows) {
    await ctx.tx`
      insert into customer_credit_ledger (tenant_id, customer_id, sale_id, amount_minor, currency, reason)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${r.customer_id}, ${saleId}, ${(-BigInt(r.amount_minor)).toString()}, ${currency}, 'reversal')
    `;
    total += BigInt(r.amount_minor);
  }
  return total;
}

function normaliseBatch(raw: unknown): { batchId: string; qtyMilli: number }[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: { batchId: string; qtyMilli: number }[] = [];
  for (const b of raw as Record<string, unknown>[]) {
    if (typeof b?.batchId === "string" && typeof b?.qtyMilli === "number") {
      out.push({ batchId: b.batchId, qtyMilli: b.qtyMilli });
    }
  }
  return out.length > 0 ? out : undefined;
}

function normaliseSerials(
  raw: unknown,
  disposition: "returned" | "rma" | "written_off",
): { value: string; disposition: "returned" | "rma" | "written_off" }[] | undefined {
  if (!Array.isArray(raw)) return undefined;
  const out: { value: string; disposition: "returned" | "rma" | "written_off" }[] = [];
  for (const s of raw as Record<string, unknown>[]) {
    if (typeof s?.value === "string") out.push({ value: s.value, disposition });
  }
  return out.length > 0 ? out : undefined;
}

/** Register the T24 correction handlers on a registry (the live server + tests). */
export function registerCorrectionHandlers(registry: HandlerRegistry): HandlerRegistry {
  registry.register("sale.reverse", saleReverseHandler);
  registry.register("return.complete", returnCompleteHandler);
  return registry;
}
