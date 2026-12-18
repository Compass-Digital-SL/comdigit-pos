import type { TenantDatabase } from "../db.js";
import { type LevelDrift, verifyStockLevels } from "../modules/inventory/index.js";

/**
 * The nightly stock-level verification job (T17). For each tenant it recomputes
 * every level from the append-only ledger and compares it to the stored
 * `stock_levels`. Levels are maintained in the same transaction as each movement,
 * so a clean result is expected; a drift means a bug or out-of-band write and is
 * raised to the alert consumer for the manager/support (data-model.md "a nightly
 * verification job recomputing levels with a drift alert").
 *
 * Read-only: it never rewrites levels — a silent self-heal would hide the bug
 * that caused the drift. Tenant discovery is the same injected stub the outbox
 * dispatcher uses (wiring it to the tenancy module is the shared T08 follow-up).
 */

export interface StockDriftReport {
  tenantId: string;
  checked: number;
  drift: LevelDrift[];
}

/** Called once per tenant when drift is found. Defaults to a structured log. */
export type StockDriftConsumer = (report: StockDriftReport) => void | Promise<void>;

export async function verifyAllTenantsStock(
  db: TenantDatabase,
  tenantIds: readonly string[],
  onDrift: StockDriftConsumer,
): Promise<number> {
  let tenantsWithDrift = 0;
  for (const tenantId of tenantIds) {
    const result = await db.runInTenantTx({ tenantId }, (tx) => verifyStockLevels(tx));
    if (!result.ok) {
      tenantsWithDrift++;
      await onDrift({ tenantId, checked: result.checked, drift: result.drift });
    }
  }
  return tenantsWithDrift;
}
