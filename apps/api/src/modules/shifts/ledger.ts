import type { CashMovement } from "@comdigit/core";
import type { TenantTx } from "../../db.js";

/**
 * The cash ledger (T25): the only writer of `cash_movements`, and the lookup that
 * ties a sale or refund to its shift. The sales module calls these inside its own
 * ingestion transaction, so a sale and its drawer cash commit together.
 */

export interface ShiftLink {
  /** Null when the terminal has no shift (an N-1 client). */
  readonly shiftId: string | null;
  /** The shift's business date, or the command's own when there is no shift. */
  readonly businessDate: string;
  readonly flags: string[];
}

/**
 * Find the shift a command belongs to and the business date it must carry. The date
 * always comes from the shift, never from the terminal's clock (sync-protocol C12).
 * It never rejects: a sale that happened must be stored, so a shift the server has
 * not seen, or has already closed, is flagged for review instead.
 */
export async function linkToShift(
  tx: TenantTx,
  cmd: { shiftId?: string | undefined; terminalId: string; businessDate: string },
): Promise<ShiftLink> {
  const rows = (await tx`
    select id, status, business_date::text as business_date from shifts
    where terminal_id = ${cmd.terminalId}
      and ${cmd.shiftId ? tx`id = ${cmd.shiftId}` : tx`status = 'open'`}
    limit 1
  `) as unknown as { id: string; status: "open" | "closed"; business_date: string }[];
  const shift = rows[0];
  if (!shift) {
    return {
      shiftId: cmd.shiftId ?? null,
      businessDate: cmd.businessDate,
      flags: cmd.shiftId ? ["shift_unknown"] : [],
    };
  }
  const flags: string[] = [];
  if (shift.status === "closed") flags.push("shift_closed");
  if (shift.business_date !== cmd.businessDate) flags.push("business_date_corrected");
  return { shiftId: shift.id, businessDate: shift.business_date, flags };
}

export interface CashPosting {
  readonly shiftId: string | null;
  readonly terminalId: string;
  readonly locationId: string;
  readonly businessDate: string;
  readonly currency: string;
  readonly commandId: string;
  readonly occurredAt: string;
  readonly saleId?: string;
  readonly returnId?: string;
  readonly reason?: string | undefined;
  readonly actorId?: string | undefined;
  readonly authorisedBy?: string | undefined;
  readonly authorised?: boolean;
}

/** Append movements to the ledger. A replayed command posts nothing twice. */
export async function postCash(
  tx: TenantTx,
  posting: CashPosting,
  movements: readonly CashMovement[],
): Promise<void> {
  for (const m of movements) {
    await tx`
      insert into cash_movements (
        tenant_id, shift_id, terminal_id, location_id, business_date, kind, amount_minor, currency,
        reason, actor_id, authorised_by, sale_id, return_id, command_id, occurred_at, authorised
      ) values (
        nullif(current_setting('app.tenant_id', true), '')::uuid, ${posting.shiftId},
        ${posting.terminalId}, ${posting.locationId}, ${posting.businessDate}, ${m.kind},
        ${m.amountMinor.toString()}, ${posting.currency}, ${posting.reason ?? null},
        ${posting.actorId ?? null}, ${posting.authorisedBy ?? null}, ${posting.saleId ?? null},
        ${posting.returnId ?? null}, ${posting.commandId}, ${posting.occurredAt},
        ${posting.authorised ?? true}
      )
      on conflict (tenant_id, command_id, kind) do nothing
    `;
  }
}
