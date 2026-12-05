import type { TenantTx } from "./db.js";

/**
 * Transactional outbox helpers (overview.md step 5, ADR-0002). Modules enqueue
 * events inside the request transaction; the worker's dispatcher reads pending
 * rows under the tenant GUC and delivers them with an idempotent consumer, so
 * delivery is at-least-once and application effects are exactly-once.
 */

export interface OutboxMessage {
  id: string;
  topic: string;
  payload: unknown;
  attempts: number;
}

export type OutboxConsumer = (message: OutboxMessage) => Promise<void>;

/**
 * Append an event to the outbox within the current tenant transaction. The
 * `tenant_id` is taken from the transaction's GUC so it always matches the RLS
 * `WITH CHECK` policy — a module cannot write an event for another tenant.
 */
export async function enqueueOutbox(tx: TenantTx, topic: string, payload: unknown): Promise<void> {
  await tx`
    insert into outbox (tenant_id, topic, payload)
    values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${topic}, ${tx.json(payload as never)})
  `;
}

/**
 * Claim and deliver this tenant's pending outbox rows. Rows are locked with
 * `FOR UPDATE SKIP LOCKED` so concurrent dispatchers never deliver the same row
 * twice, then marked `dispatched` in the same transaction after the consumer
 * succeeds. Returns the number of rows processed. Must run inside a tenant tx.
 */
export async function dispatchTenantOutbox(
  tx: TenantTx,
  consume: OutboxConsumer,
  batchSize = 100,
): Promise<number> {
  const rows = (await tx`
    select id, topic, payload, attempts
    from outbox
    where status = 'pending'
    order by created_at asc
    for update skip locked
    limit ${batchSize}
  `) as unknown as { id: string; topic: string; payload: unknown; attempts: number }[];

  for (const row of rows) {
    await consume({ id: row.id, topic: row.topic, payload: row.payload, attempts: row.attempts });
    await tx`
      update outbox
      set status = 'dispatched', dispatched_at = now(), attempts = attempts + 1
      where id = ${row.id}
    `;
  }
  return rows.length;
}

/**
 * Wrap a consumer so each message id is delivered to the inner handler at most
 * once, even if the same row is presented again (crash-redelivery, manual
 * replay). In production the dedup set is a `processed_events` table; here it is
 * an injected set so the guarantee is testable and the dispatcher stays pure.
 */
export function idempotentConsumer(
  inner: OutboxConsumer,
  processed: Set<string> = new Set(),
): OutboxConsumer {
  return async (message) => {
    if (processed.has(message.id)) return;
    await inner(message);
    processed.add(message.id);
  };
}
