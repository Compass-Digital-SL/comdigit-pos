import type { TenantDatabase } from "../db.js";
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
