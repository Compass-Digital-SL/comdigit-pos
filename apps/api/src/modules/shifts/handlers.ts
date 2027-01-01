import {
  type CardSettlementInput,
  ShiftCashMovementPayload,
  ShiftClosePayload,
  ShiftOpenPayload,
  type ShiftReport as WireReport,
} from "@comdigit/contracts";
import {
  type BankSettlementLine,
  type CardReconciliation,
  cashMovement,
  cashVariance,
  countedCash,
  reconcileCards,
  shiftReportToWire,
  varianceExceeds,
} from "@comdigit/core";
import type { TenantTx } from "../../db.js";
import { enqueueOutbox } from "../../outbox.js";
import type { RouteContext } from "../../registry/define-route.js";
import { staffHolds } from "../access/index.js";
import { record as auditRecord } from "../audit/index.js";
import { type ShiftCardTransaction, shiftCardTransactions } from "../payments/index.js";
import { resolveSettings } from "../settings/index.js";
import {
  type CommandHandler,
  type HandlerCommand,
  type HandlerCtx,
  type HandlerRegistry,
  QuarantineError,
} from "../sync/index.js";
import { postCash } from "./ledger.js";
import { computeReport } from "./report.js";

/**
 * Ingestion of `shift.open`, `shift.cash_movement` and `shift.close` (T25,
 * sync-protocol §5). Each runs in the push processor's tenant transaction. That
 * transaction is **not** rolled back on a QuarantineError, so every check comes
 * before the first write.
 */

interface ShiftRow {
  id: string;
  terminal_id: string;
  location_id: string;
  business_date: string;
  status: "open" | "closed";
  currency: string;
}

/** Validate a payload and that it speaks for the terminal that pushed it. */
function parse<T extends { terminalId: string }>(
  schema: {
    safeParse(
      v: unknown,
    ):
      | { success: true; data: T }
      | { success: false; error: { issues: { message: string; path: PropertyKey[] }[] } };
  },
  cmd: HandlerCommand,
): T {
  const parsed = schema.safeParse(cmd.payload);
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new QuarantineError(
      `invalid ${cmd.type} payload: ${issue?.path.join(".") ?? ""} ${issue?.message ?? "schema error"}`,
    );
  }
  if (parsed.data.terminalId.toLowerCase() !== cmd.terminalId.toLowerCase()) {
    throw new QuarantineError(`${cmd.type}: the payload names another terminal`);
  }
  return parsed.data;
}

/** Lock the shift row; only the terminal that owns it may act on it. */
async function lockShift(tx: TenantTx, cmd: HandlerCommand, shiftId: string): Promise<ShiftRow> {
  const rows = (await tx`
    select id, terminal_id, location_id, business_date::text as business_date, status, currency
    from shifts where id = ${shiftId} and terminal_id = ${cmd.terminalId}
    for update
  `) as unknown as ShiftRow[];
  const shift = rows[0];
  if (!shift) throw new QuarantineError(`${cmd.type}: unknown shift ${shiftId}`);
  return shift;
}

/** Does the person who acted, or the manager who approved, hold the permission? */
async function isAuthorised(
  tx: TenantTx,
  permission: string,
  locationId: string,
  actorId: string,
  approverId: string | undefined,
): Promise<boolean> {
  return (
    (await staffHolds(tx, actorId, permission, locationId)) ||
    (approverId !== undefined && (await staffHolds(tx, approverId, permission, locationId)))
  );
}

export const shiftOpenHandler: CommandHandler = async (ctx, cmd) => {
  const p = parse(ShiftOpenPayload, cmd);

  const terminals = (await ctx.tx`
    select location_id from terminals where id = ${cmd.terminalId}
  `) as unknown as { location_id: string }[];
  const locationId = terminals[0]?.location_id;
  if (!locationId) throw new QuarantineError("shift.open: unknown terminal");

  const clash = (await ctx.tx`
    select id from shifts
    where id = ${p.shiftId} or (terminal_id = ${cmd.terminalId} and status = 'open')
  `) as unknown as { id: string }[];
  if (clash.some((s) => s.id === p.shiftId)) return { serverRef: p.shiftId, flags: ["duplicate"] };
  if (clash[0]) {
    throw new QuarantineError(`shift.open: shift ${clash[0].id} is still open on this terminal`);
  }

  await ctx.tx`
    insert into shifts (
      id, tenant_id, terminal_id, location_id, business_date, currency, float_minor,
      opened_at, opened_by, open_command_id
    ) values (
      ${p.shiftId}, nullif(current_setting('app.tenant_id', true), '')::uuid, ${cmd.terminalId},
      ${locationId}, ${p.businessDate}, ${p.currency}, ${p.floatMinor}, ${p.openedAt},
      ${p.openedBy}, ${cmd.commandId}
    )
  `;
  await postCash(
    ctx.tx,
    {
      shiftId: p.shiftId,
      terminalId: cmd.terminalId,
      locationId,
      businessDate: p.businessDate,
      currency: p.currency,
      commandId: cmd.commandId,
      occurredAt: p.openedAt,
      actorId: p.openedBy,
    },
    [cashMovement("float", BigInt(p.floatMinor))],
  );
  return { serverRef: p.shiftId, flags: [] };
};

export const cashMovementHandler: CommandHandler = async (ctx, cmd) => {
  const p = parse(ShiftCashMovementPayload, cmd);
  const shift = await lockShift(ctx.tx, cmd, p.shiftId);

  // The drawer has already been opened, so a missing permission is recorded and
  // flagged for loss prevention, not refused.
  const permission = p.kind === "no_sale" ? "cash.no_sale" : "cash.movement";
  const authorised = await isAuthorised(
    ctx.tx,
    permission,
    shift.location_id,
    p.actorId,
    p.authorisedBy,
  );
  const flags: string[] = [];
  if (!authorised) flags.push("unauthorised");
  if (shift.status === "closed") flags.push("shift_closed");

  await postCash(
    ctx.tx,
    {
      shiftId: shift.id,
      terminalId: cmd.terminalId,
      locationId: shift.location_id,
      businessDate: shift.business_date,
      currency: shift.currency,
      commandId: cmd.commandId,
      occurredAt: p.occurredAt,
      reason: p.reason,
      actorId: p.actorId,
      authorisedBy: p.authorisedBy,
      authorised,
    },
    [cashMovement(p.kind, BigInt(p.amountMinor))],
  );
  await auditRecord(ctx.tx, ctx.tenantId, {
    action: `cash.${p.kind}`,
    entityType: "shift",
    entityId: shift.id,
    terminalId: cmd.terminalId,
    actorUserId: p.actorId,
    ...(p.reason ? { reason: p.reason } : {}),
    afterSummary: {
      amountMinor: p.amountMinor,
      authorisedBy: p.authorisedBy ?? null,
      authorised,
    },
  });
  return { serverRef: shift.id, flags };
};

export const shiftCloseHandler: CommandHandler = async (ctx, cmd) => {
  const p = parse(ShiftClosePayload, cmd);
  if (countedCash(p.counts) !== BigInt(p.countedMinor)) {
    throw new QuarantineError("shift.close: the counted total does not match the denominations");
  }
  if (new Set(p.counts.map((c) => c.denominationMinor)).size !== p.counts.length) {
    throw new QuarantineError("shift.close: a denomination is counted twice");
  }
  const shift = await lockShift(ctx.tx, cmd, p.shiftId);
  if (shift.status === "closed") throw new QuarantineError("shift.close: already closed");

  const report = await computeReport(ctx.tx, shift, p.declared.voidsCount);
  const z = shiftReportToWire(report);
  const expected = report.cash.expectedMinor;
  const counted = BigInt(p.countedMinor);
  const variance = cashVariance(counted, expected);
  const overLimit = varianceExceeds(variance, await varianceLimit(ctx, shift.location_id));

  const cards = await shiftCardTransactions(ctx.tx, shift.id);
  const flags: string[] = [];
  if (overLimit) flags.push("cash_variance");
  if (disagrees(p.declared, z)) flags.push("z_mismatch");
  if (!p.settlement && cards.some((c) => c.state !== "voided")) flags.push("card_not_reconciled");
  // The drawer is counted and the till shut, so this is flagged, not refused.
  if (!(await isAuthorised(ctx.tx, "shift.open", shift.location_id, p.closedBy, p.authorisedBy))) {
    flags.push("unauthorised");
  }

  for (const c of p.counts) {
    await ctx.tx`
      insert into shift_counts (tenant_id, shift_id, denomination_minor, quantity)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${shift.id},
        ${c.denominationMinor}, ${c.quantity})
    `;
  }
  if (p.settlement) {
    flags.push(...(await writeSettlement(ctx.tx, shift, p.settlement, cards)));
  } else {
    // Without a bank report the cards go unchecked, but an uncertain one still needs deciding.
    await writeCardItems(ctx.tx, shift, null, { uncertain: reconcileCards(cards, []).uncertain });
  }

  await ctx.tx`
    update shifts set
      status = 'closed', closed_at = ${p.closedAt}, closed_by = ${p.closedBy},
      close_authorised_by = ${p.authorisedBy ?? null}, close_command_id = ${cmd.commandId},
      expected_minor = ${expected.toString()}, counted_minor = ${counted.toString()},
      variance_minor = ${variance.toString()}, variance_flagged = ${overLimit},
      z_report = ${ctx.tx.json(z as never)}, flags = ${ctx.tx.json(flags)}
    where id = ${shift.id}
  `;

  const outcome = {
    shiftId: shift.id,
    terminalId: cmd.terminalId,
    locationId: shift.location_id,
    businessDate: shift.business_date,
    expectedMinor: z.cash.expectedMinor,
    countedMinor: p.countedMinor,
    varianceMinor: Number(variance),
    flags,
  };
  await auditRecord(ctx.tx, ctx.tenantId, {
    action: "shift.closed",
    entityType: "shift",
    entityId: shift.id,
    terminalId: cmd.terminalId,
    actorUserId: p.closedBy,
    ...(flags.length > 0 ? { reason: flags.join(",") } : {}),
    afterSummary: outcome,
  });
  await enqueueOutbox(ctx.tx, "shift.closed", outcome);
  // Its own topic so T36 can push an alert without inspecting every close.
  if (overLimit) await enqueueOutbox(ctx.tx, "shift.cash_variance", outcome);
  return { serverRef: shift.id, flags };
};

async function varianceLimit(ctx: HandlerCtx, locationId: string): Promise<bigint> {
  const route = { tx: ctx.tx, tenantId: ctx.tenantId, locationId } as unknown as RouteContext;
  const settings = await resolveSettings(route, "pos-core");
  return BigInt(Number(settings.cashVarianceAlertMinor ?? 0));
}

/** Did the terminal print a different Z from the one the server derived? */
function disagrees(declared: WireReport, server: WireReport): boolean {
  return (
    declared.salesCount !== server.salesCount ||
    declared.grossMinor !== server.grossMinor ||
    declared.taxMinor !== server.taxMinor ||
    declared.noSaleCount !== server.noSaleCount ||
    declared.cash.expectedMinor !== server.cash.expectedMinor
  );
}

/** Match the bank report against the server's own card tenders and store every row. */
async function writeSettlement(
  tx: TenantTx,
  shift: ShiftRow,
  input: CardSettlementInput,
  cards: readonly ShiftCardTransaction[],
): Promise<string[]> {
  const bank = input.lines.map((l) => ({
    approvalCode: l.approvalCode,
    last4: l.last4 ?? null,
    amountMinor: BigInt(l.amountMinor),
  }));
  const result = reconcileCards(cards, bank);
  const headers = (await tx`
    insert into card_settlements (
      tenant_id, shift_id, source, reference, currency, reported_minor, bank_total_minor, pos_total_minor
    ) values (
      nullif(current_setting('app.tenant_id', true), '')::uuid, ${shift.id}, ${input.source},
      ${input.reference ?? null}, ${shift.currency}, ${input.reportedMinor},
      ${result.bankTotalMinor.toString()}, ${result.posTotalMinor.toString()}
    ) returning id
  `) as unknown as { id: string }[];
  const open = await writeCardItems(tx, shift, headers[0]?.id as string, result);

  const flags: string[] = [];
  if (open > 0) flags.push("card_unmatched");
  if (result.bankTotalMinor !== BigInt(input.reportedMinor))
    flags.push("settlement_total_mismatch");
  return flags;
}

/** Store the match result, one row per pair or open item. Returns how many are open. */
async function writeCardItems(
  tx: TenantTx,
  shift: ShiftRow,
  settlementId: string | null,
  result: Partial<CardReconciliation<ShiftCardTransaction, BankSettlementLine>>,
): Promise<number> {
  const row = (
    status: "matched" | "unmatched_pos" | "unmatched_bank" | "uncertain",
    pos: ShiftCardTransaction | null,
    line: BankSettlementLine | null,
  ) => ({
    settlement_id: settlementId,
    shift_id: shift.id,
    location_id: shift.location_id,
    status,
    card_tender_id: pos?.source === "sale" ? pos.ref : null,
    refund_tender_id: pos?.source === "refund" ? pos.ref : null,
    pos_amount_minor: pos ? pos.amountMinor.toString() : null,
    bank_amount_minor: line ? line.amountMinor.toString() : null,
    approval_code: pos?.approvalCode ?? line?.approvalCode ?? null,
    last4: pos?.last4 ?? line?.last4 ?? null,
  });
  const items = [
    ...(result.matched ?? []).map((m) => row("matched", m.pos, m.bank)),
    ...(result.unmatchedPos ?? []).map((p) => row("unmatched_pos", p, null)),
    ...(result.unmatchedBank ?? []).map((b) => row("unmatched_bank", null, b)),
    ...(result.uncertain ?? []).map((u) => row("uncertain", u.pos, u.bank)),
  ];
  if (items.length === 0) return 0;
  // One statement: a busy till settles hundreds of card sales.
  await tx`
    insert into card_settlement_items (
      tenant_id, settlement_id, shift_id, location_id, status, card_tender_id, refund_tender_id,
      pos_amount_minor, bank_amount_minor, approval_code, last4
    )
    select nullif(current_setting('app.tenant_id', true), '')::uuid, r.*
    from jsonb_to_recordset(${tx.json(items as never)}) as r(
      settlement_id uuid, shift_id uuid, location_id uuid, status card_match_status,
      card_tender_id uuid, refund_tender_id uuid, pos_amount_minor bigint,
      bank_amount_minor bigint, approval_code text, last4 char(4)
    )
  `;
  return items.filter((i) => i.status !== "matched").length;
}

export function registerShiftHandlers(registry: HandlerRegistry): HandlerRegistry {
  registry.register("shift.open", shiftOpenHandler);
  registry.register("shift.cash_movement", cashMovementHandler);
  registry.register("shift.close", shiftCloseHandler);
  return registry;
}
