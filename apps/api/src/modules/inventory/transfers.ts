import type {
  CreateTransferBody,
  ReceiveTransferBody,
  Transfer,
  TransferLine,
  TransferStatus,
} from "@comdigit/contracts";
import { receivableMilli } from "@comdigit/core";
import {
  ApiError,
  BadRequestError,
  ConflictError,
  ForbiddenError,
  NotFoundError,
} from "../../errors.js";
import { assertLocationAllowed, holdsAt, permittedLocations } from "../../location-scope.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record as auditRecord } from "../audit/index.js";
import { isModuleEnabled } from "../settings/index.js";
import { getCost, recordMovements } from "./service.js";

/**
 * Stock transfers between locations (T19). A transfer moves stock from a source to a
 * destination through an in-transit state: `draft → sent → received → closed`. On
 * send, a `transfer_out` leaves the source and the stock is in transit; on receive,
 * a `transfer_in` arrives at the destination; a line received short of what was sent
 * is a discrepancy (lost in transit) recorded with a reason on close. On-hand always
 * derives from the ledger (`recordMovements`) — these functions own only the
 * workflow. Expired batches are blocked from dispatch by `recordMovements`.
 *
 * Every step locks the transfer row first, so two requests cannot both post its
 * stock. The source's staff create, send and cancel; the destination's staff receive
 * and close, because only they know what arrived; both can see it.
 *
 * A transfer is a licensed feature (`transfers`, which depends on `multi-location`);
 * the service gates on it, as serials gate on `serials-warranty`. The in-transit
 * balance arithmetic (never lose stock) is pure `@comdigit/core` (`transfer.ts`).
 */

const TRANSFERS_MODULE = "transfers";

class TransfersDisabledError extends ApiError {
  constructor() {
    super({
      status: 422,
      code: "module-feature-disabled",
      title: "Unprocessable Entity",
      detail: "Transfers require the 'transfers' module, which is not enabled.",
    });
  }
}

async function assertTransfersEnabled(ctx: RouteContext): Promise<void> {
  if (!(await isModuleEnabled(ctx.tx, ctx.tenantId, TRANSFERS_MODULE))) {
    throw new TransfersDisabledError();
  }
}

function asDbError(err: unknown): never {
  const e = err as { code?: string; constraint_name?: string };
  if (e?.code === "23514" && e.constraint_name === "transfers_distinct_locations_chk") {
    throw new BadRequestError("A transfer's source and destination must differ.");
  }
  if (e?.code === "23503") {
    throw new BadRequestError("A referenced location, variant, batch or serial does not exist.");
  }
  throw err;
}

// --- Row mapping -----------------------------------------------------------

type TransferRow = {
  id: string;
  reference: string | null;
  from_location_id: string;
  to_location_id: string;
  status: TransferStatus;
  note: string | null;
  sent_at: Date | null;
  received_at: Date | null;
  closed_at: Date | null;
};
const iso = (d: Date | null): string | null => (d == null ? null : new Date(d).toISOString());
const toTransfer = (r: TransferRow): Transfer => ({
  id: r.id,
  reference: r.reference,
  fromLocationId: r.from_location_id,
  toLocationId: r.to_location_id,
  status: r.status,
  note: r.note,
  sentAt: iso(r.sent_at),
  receivedAt: iso(r.received_at),
  closedAt: iso(r.closed_at),
});

type LineRow = {
  id: string;
  transfer_id: string;
  variant_id: string;
  batch_id: string | null;
  serial_id: string | null;
  qty_milli: string;
  received_qty_milli: string;
  discrepancy_reason: string | null;
  note: string | null;
};
const toLine = (r: LineRow): TransferLine => ({
  id: r.id,
  transferId: r.transfer_id,
  variantId: r.variant_id,
  batchId: r.batch_id,
  serialId: r.serial_id,
  qtyMilli: Number(r.qty_milli),
  receivedQtyMilli: Number(r.received_qty_milli),
  discrepancyReason: r.discrepancy_reason,
  note: r.note,
});

const TRANSFER_COLS =
  "id, reference, from_location_id, to_location_id, status, note, sent_at, received_at, closed_at";
const LINE_COLS =
  "id, transfer_id, variant_id, batch_id, serial_id, (qty_milli * 1000)::bigint as qty_milli, (received_qty_milli * 1000)::bigint as received_qty_milli, discrepancy_reason, note";

// --- Reads -----------------------------------------------------------------

async function loadTransfer(ctx: RouteContext, id: string): Promise<TransferRow> {
  const rows = (await ctx.tx`
    select ${ctx.tx.unsafe(TRANSFER_COLS)} from transfers where id = ${id}
  `) as unknown as TransferRow[];
  if (!rows[0]) throw new NotFoundError("Transfer not found.");
  return rows[0];
}

/**
 * Load a transfer to change it, for a caller who may act at the given end. The row
 * lock makes concurrent requests take turns, so the second one sees the status and
 * received quantities the first one left.
 */
async function lockTransfer(
  ctx: RouteContext,
  id: string,
  end: "from_location_id" | "to_location_id",
): Promise<TransferRow> {
  const rows = (await ctx.tx`
    select ${ctx.tx.unsafe(TRANSFER_COLS)} from transfers where id = ${id} for update
  `) as unknown as TransferRow[];
  if (!rows[0]) throw new NotFoundError("Transfer not found.");
  assertLocationAllowed(ctx, rows[0][end]);
  return rows[0];
}

async function loadLines(ctx: RouteContext, id: string): Promise<LineRow[]> {
  return (await ctx.tx`
    select ${ctx.tx.unsafe(LINE_COLS)} from transfer_lines
    where transfer_id = ${id} order by created_at asc, id asc
  `) as unknown as LineRow[];
}

export async function getTransfer(
  ctx: RouteContext,
  id: string,
): Promise<{ transfer: Transfer; lines: TransferLine[] }> {
  const transfer = await loadTransfer(ctx, id);
  const ends = [transfer.from_location_id, transfer.to_location_id];
  if (!ends.some((l) => holdsAt(ctx, ctx.permission, l))) {
    throw new ForbiddenError("This transfer is between locations you do not have access to.");
  }
  return { transfer: toTransfer(transfer), lines: (await loadLines(ctx, id)).map(toLine) };
}

export interface ListTransfersArgs {
  status?: TransferStatus | undefined;
  locationId?: string | undefined;
  limit: number;
  offset: number;
}
export async function listTransfers(
  ctx: RouteContext,
  args: ListTransfersArgs,
): Promise<{ transfers: Transfer[]; total: number }> {
  const status = args.status ?? null;
  const loc = args.locationId ?? null;
  const locs = permittedLocations(ctx);
  const totalRows = (await ctx.tx`
    select count(*)::int as n from transfers
    where (${status}::transfer_status is null or status = ${status}::transfer_status)
      and (${loc}::uuid is null or from_location_id = ${loc} or to_location_id = ${loc})
      and (${locs}::uuid[] is null or from_location_id = any(${locs}::uuid[])
        or to_location_id = any(${locs}::uuid[]))
  `) as unknown as { n: number }[];
  const rows = (await ctx.tx`
    select ${ctx.tx.unsafe(TRANSFER_COLS)} from transfers
    where (${status}::transfer_status is null or status = ${status}::transfer_status)
      and (${loc}::uuid is null or from_location_id = ${loc} or to_location_id = ${loc})
      and (${locs}::uuid[] is null or from_location_id = any(${locs}::uuid[])
        or to_location_id = any(${locs}::uuid[]))
    order by created_at desc
    limit ${args.limit} offset ${args.offset}
  `) as unknown as TransferRow[];
  return { transfers: rows.map(toTransfer), total: totalRows[0]?.n ?? 0 };
}

// --- Create (draft) --------------------------------------------------------

export async function createTransfer(
  ctx: RouteContext,
  body: CreateTransferBody,
): Promise<{ transfer: Transfer; lines: TransferLine[] }> {
  await assertTransfersEnabled(ctx);
  if (body.fromLocationId === body.toLocationId) {
    throw new BadRequestError("A transfer's source and destination must differ.");
  }
  // The destination may be any location: sending there is what a transfer is for.
  assertLocationAllowed(ctx, body.fromLocationId);
  try {
    const rows = (await ctx.tx`
      insert into transfers (tenant_id, reference, from_location_id, to_location_id, note)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${body.reference ?? null}, ${body.fromLocationId}, ${body.toLocationId}, ${body.note ?? null})
      returning ${ctx.tx.unsafe(TRANSFER_COLS)}
    `) as unknown as TransferRow[];
    const transfer = rows[0] as TransferRow;
    for (const line of body.lines) {
      await ctx.tx`
        insert into transfer_lines (tenant_id, transfer_id, variant_id, batch_id, serial_id, qty_milli, note)
        values (nullif(current_setting('app.tenant_id', true), '')::uuid,
          ${transfer.id}, ${line.variantId}, ${line.batchId ?? null}, ${line.serialId ?? null},
          ${line.qtyMilli}::numeric / 1000, ${line.note ?? null})
      `;
    }
    return {
      transfer: toTransfer(transfer),
      lines: (await loadLines(ctx, transfer.id)).map(toLine),
    };
  } catch (err) {
    asDbError(err);
  }
}

/**
 * 409 unless every serial on the transfer is one unit of its line's product, in stock
 * at the source. Locks them, so two transfers cannot both send the same unit.
 */
async function assertSerialsAtSource(
  ctx: RouteContext,
  fromLocationId: string,
  lines: LineRow[],
): Promise<void> {
  const wanted = lines.filter((l) => l.serial_id !== null);
  if (wanted.length === 0) return;
  const ids = [...new Set(wanted.map((l) => l.serial_id as string))];
  const rows = (await ctx.tx`
    select id, variant_id from serials
    where id = any(${ids}::uuid[]) and status in ('in_stock', 'returned')
      and (location_id is null or location_id = ${fromLocationId})
    order by id for update
  `) as unknown as { id: string; variant_id: string }[];
  const variantOf = new Map(rows.map((r) => [r.id, r.variant_id]));
  const ok =
    ids.length === wanted.length &&
    wanted.every(
      (l) => variantOf.get(l.serial_id as string) === l.variant_id && Number(l.qty_milli) === 1000,
    );
  if (!ok) {
    throw new ConflictError(
      "A serial on this transfer is not in stock at the source, or is listed wrongly.",
      "serial-not-at-source",
    );
  }
}

// --- Send (draft → sent): out movements + in-transit -----------------------

export async function sendTransfer(
  ctx: RouteContext,
  id: string,
): Promise<{ transfer: Transfer; lines: TransferLine[] }> {
  await assertTransfersEnabled(ctx);
  const transfer = await lockTransfer(ctx, id, "from_location_id");
  if (transfer.status !== "draft") {
    throw new ConflictError(`A ${transfer.status} transfer cannot be sent.`, "transfer-not-draft");
  }
  const lines = await loadLines(ctx, id);
  if (lines.length === 0) throw new BadRequestError("A transfer has no lines to send.");

  await assertSerialsAtSource(ctx, transfer.from_location_id, lines);

  // Dispatch each line: a negative movement at the source. recordMovements blocks
  // expired batches on transfer_out, so an expired lot refuses the whole send.
  await recordMovements(
    ctx,
    lines.map((l) => ({
      variantId: l.variant_id,
      locationId: transfer.from_location_id,
      qtyMilli: -Number(l.qty_milli),
      reason: "transfer_out" as const,
      batchId: l.batch_id ?? undefined,
      serialId: l.serial_id ?? undefined,
      refType: "transfer",
      refId: id,
    })),
  );

  // Serials leave the source and are now in transit.
  const serialIds = lines.map((l) => l.serial_id).filter((s): s is string => s != null);
  if (serialIds.length > 0) {
    await ctx.tx`
      update serials set status = 'in_transit', updated_at = now()
      where id = any(${serialIds}::uuid[])
    `;
  }

  const rows = (await ctx.tx`
    update transfers set status = 'sent', sent_at = now(), sent_by = ${ctx.userId ?? null},
      updated_at = now()
    where id = ${id}
    returning ${ctx.tx.unsafe(TRANSFER_COLS)}
  `) as unknown as TransferRow[];
  return {
    transfer: toTransfer(rows[0] as TransferRow),
    lines: (await loadLines(ctx, id)).map(toLine),
  };
}

// --- Receive (sent → received when complete): in movements -----------------

export async function receiveTransfer(
  ctx: RouteContext,
  id: string,
  body: ReceiveTransferBody,
): Promise<{ transfer: Transfer; lines: TransferLine[] }> {
  await assertTransfersEnabled(ctx);
  const transfer = await lockTransfer(ctx, id, "to_location_id");
  if (transfer.status !== "sent") {
    throw new ConflictError(
      `Only a sent transfer can be received (this one is ${transfer.status}).`,
      "transfer-not-sent",
    );
  }
  const lines = await loadLines(ctx, id);
  const byId = new Map(lines.map((l) => [l.id, l]));

  // Aggregate receipts by line first, so repeated lineIds in one request cannot each
  // pass the per-entry check and together over-receive (which would create phantom
  // stock at the destination and break the never-lose/create-stock invariant).
  const receiptByLine = new Map<string, number>();
  for (const r of body.lines) {
    if (!byId.has(r.lineId)) {
      throw new BadRequestError(`Line ${r.lineId} is not part of this transfer.`);
    }
    receiptByLine.set(r.lineId, (receiptByLine.get(r.lineId) ?? 0) + r.receivedMilli);
  }

  // Validate every line's total receipt against what is still in transit (core arithmetic).
  for (const [lineId, receivedMilli] of receiptByLine) {
    const line = byId.get(lineId) as LineRow;
    const room = receivableMilli({
      sentMilli: BigInt(line.qty_milli),
      receivedMilli: BigInt(line.received_qty_milli),
    });
    if (BigInt(receivedMilli) > room) {
      throw new BadRequestError("Cannot receive more than is in transit for a line.");
    }
  }

  // Accept each quantity at the destination (transfer_in, carrying the source cost
  // so the destination's weighted-average cost stays meaningful).
  for (const [lineId, receivedMilli] of receiptByLine) {
    const line = byId.get(lineId) as LineRow;
    const cost = await getCost(ctx, line.variant_id, transfer.from_location_id);
    await recordMovements(ctx, [
      {
        variantId: line.variant_id,
        locationId: transfer.to_location_id,
        qtyMilli: receivedMilli,
        reason: "transfer_in",
        unitCostMinor: cost.avgCostMinor > 0 ? cost.avgCostMinor : undefined,
        batchId: line.batch_id ?? undefined,
        serialId: line.serial_id ?? undefined,
        refType: "transfer",
        refId: id,
      },
    ]);
    await ctx.tx`
      update transfer_lines
        set received_qty_milli = received_qty_milli + ${receivedMilli}::numeric / 1000,
            updated_at = now()
      where id = ${line.id}
    `;
    if (line.serial_id) {
      await ctx.tx`
        update serials set status = 'in_stock', location_id = ${transfer.to_location_id},
          updated_at = now()
        where id = ${line.serial_id}
      `;
    }
  }

  // Fully received? Then the transfer is received. Otherwise it stays sent (more may
  // arrive, or it is closed short with a discrepancy).
  const fresh = await loadLines(ctx, id);
  const complete = fresh.every((l) => Number(l.received_qty_milli) >= Number(l.qty_milli));
  if (complete) {
    await ctx.tx`
      update transfers set status = 'received', received_at = now(),
        received_by = ${ctx.userId ?? null}, updated_at = now()
      where id = ${id}
    `;
  }
  return getTransfer(ctx, id);
}

// --- Close (→ closed): short lines record a discrepancy with a reason ---------

export async function closeTransfer(
  ctx: RouteContext,
  id: string,
  discrepancyReason?: string | undefined,
): Promise<{ transfer: Transfer; lines: TransferLine[] }> {
  await assertTransfersEnabled(ctx);
  const transfer = await lockTransfer(ctx, id, "to_location_id");
  if (transfer.status !== "sent" && transfer.status !== "received") {
    throw new ConflictError(`A ${transfer.status} transfer cannot be closed.`, "transfer-not-open");
  }
  const lines = await loadLines(ctx, id);
  const short = lines.filter((l) => Number(l.received_qty_milli) < Number(l.qty_milli));
  if (short.length > 0 && !discrepancyReason) {
    throw new BadRequestError(
      "Closing a transfer with unreceived stock needs a discrepancy reason.",
    );
  }
  if (short.length > 0) {
    await ctx.tx`
      update transfer_lines set discrepancy_reason = ${discrepancyReason as string}, updated_at = now()
      where transfer_id = ${id} and received_qty_milli < qty_milli
    `;
    // A short close means stock left the source and never arrived — a recorded loss.
    await auditRecord(ctx.tx, ctx.tenantId, {
      action: "inventory.transfer.discrepancy",
      entityType: "transfer",
      entityId: id,
      actorUserId: ctx.userId ?? null,
      impersonatorUserId: ctx.impersonatorUserId ?? null,
      reason: discrepancyReason ?? null,
      afterSummary: { shortLines: short.length },
    });
  }
  await ctx.tx`
    update transfers set status = 'closed', closed_at = now(), updated_at = now() where id = ${id}
  `;
  return getTransfer(ctx, id);
}

// --- Cancel (draft → cancelled) --------------------------------------------

export async function cancelTransfer(
  ctx: RouteContext,
  id: string,
): Promise<{ transfer: Transfer; lines: TransferLine[] }> {
  await assertTransfersEnabled(ctx);
  const transfer = await lockTransfer(ctx, id, "from_location_id");
  if (transfer.status !== "draft") {
    throw new ConflictError("Only a draft transfer can be cancelled.", "transfer-not-draft");
  }
  await ctx.tx`
    update transfers set status = 'cancelled', updated_at = now() where id = ${id}
  `;
  return getTransfer(ctx, id);
}
