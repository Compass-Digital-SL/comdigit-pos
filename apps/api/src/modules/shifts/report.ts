import {
  buildShiftReport,
  type CashMovement,
  type CashMovementKind,
  type ShiftReport,
  type ShiftSalesTotals,
} from "@comdigit/core";
import type { TenantTx } from "../../db.js";

/**
 * The server's X/Z figures (T25): cash from this module's ledger, sales and refund
 * totals from the sales module. Sales already depends on shifts (it posts cash), so
 * it *registers* its totals here rather than being imported, which would be a cycle.
 */

export type SalesTotalsSource = (tx: TenantTx, shiftId: string) => Promise<ShiftSalesTotals>;

let salesTotals: SalesTotalsSource | undefined;

/** Called once by the sales module when it loads. */
export function registerSalesTotalsSource(source: SalesTotalsSource): void {
  salesTotals = source;
}

export async function computeReport(
  tx: TenantTx,
  shift: { id: string; currency: string },
  voidsCount: number,
): Promise<ShiftReport> {
  if (!salesTotals) throw new Error("shifts: the sales module has not registered its totals.");
  const movements = (await tx`
    select kind, amount_minor::text as amount from cash_movements
    where shift_id = ${shift.id} and currency = ${shift.currency}
  `) as unknown as { kind: CashMovementKind; amount: string }[];
  return buildShiftReport({
    currency: shift.currency,
    totals: await salesTotals(tx, shift.id),
    movements: movements.map(
      (m): CashMovement => ({
        kind: m.kind,
        amountMinor: BigInt(m.amount),
      }),
    ),
    voidsCount,
  });
}
