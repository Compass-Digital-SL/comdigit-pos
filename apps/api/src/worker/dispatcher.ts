import type { TenantDatabase } from "../db.js";
import { record } from "../modules/audit/index.js";
import { verifyStockLevels } from "../modules/inventory/index.js";
import { dispatchTenantOutbox, idempotentConsumer, type OutboxConsumer } from "../outbox.js";

/**
 * Drain the outbox for a set of tenants. Each tenant is processed inside its
 * own tenant transaction (so RLS scopes the scan), and the consumer is wrapped
 * once per tenant with the dedup set, giving at-least-once delivery with
 * exactly-once application effects. Returns the total rows dispatched.
 *
 * **Tenant discovery is a stub (T05):** `tenantIds` is injected. Wiring it to
 * the tenancy module (T08) — enumerate the tenants in this customer DB — is the
 * documented follow-up.
 */
export async function dispatchAllTenants(
  db: TenantDatabase,
  tenantIds: readonly string[],
  consume: OutboxConsumer,
  dedup: Map<string, Set<string>> = new Map(),
): Promise<number> {
  let total = 0;
  for (const tenantId of tenantIds) {
    let seen = dedup.get(tenantId);
    if (!seen) {
      seen = new Set();
      dedup.set(tenantId, seen);
    }
    const consumer = idempotentConsumer(consume, seen);
    total += await db.runInTenantTx({ tenantId }, (tx) => dispatchTenantOutbox(tx, consumer));
  }
  return total;
}

/** One tenant's level-drift result from the nightly verification job. */
export interface LevelVerifyResult {
  tenantId: string;
  checked: number;
  driftCount: number;
}

/**
 * The nightly stock-level verification job (T17): for each tenant, recompute
 * every level from the append-only ledger and compare it to the stored level.
 * Runs inside the tenant transaction (RLS-scoped). On drift it writes an audit
 * row (`inventory.level_drift`) so the manager is alerted; the stored level is
 * left as-is for support to reconcile (the ledger is the source of truth).
 * Returns a per-tenant summary. Tenant discovery is injected (stub, as the
 * outbox dispatcher's is).
 */
export async function verifyLevelsForTenants(
  db: TenantDatabase,
  tenantIds: readonly string[],
  onDrift?: (result: LevelVerifyResult) => void,
): Promise<LevelVerifyResult[]> {
  const results: LevelVerifyResult[] = [];
  for (const tenantId of tenantIds) {
    const result = await db.runInTenantTx({ tenantId }, async (tx) => {
      const { checked, drift } = await verifyStockLevels(tx);
      if (drift.length > 0) {
        await record(tx, tenantId, {
          action: "inventory.level_drift",
          entityType: "stock_levels",
          afterSummary: { checked, drift: drift.slice(0, 50) },
        });
      }
      return { tenantId, checked, driftCount: drift.length };
    });
    results.push(result);
    if (result.driftCount > 0) onDrift?.(result);
  }
  return results;
}
