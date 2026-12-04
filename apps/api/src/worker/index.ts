import { PgBoss } from "pg-boss";
import type { AppConfig } from "../config.js";
import type { TenantDatabase } from "../db.js";
import type { OutboxConsumer } from "../outbox.js";
import { dispatchAllTenants } from "./dispatcher.js";

/**
 * The worker role (ADR-0002: `ROLE=worker`). Background jobs run on pg-boss.
 * The reference job is the outbox dispatcher: on a schedule it drains each
 * tenant's pending outbox and delivers events to the consumer. Real consumers
 * (notifications, SSE via pg_notify, webhooks) arrive with their modules; here
 * the default consumer just logs, proving the pipeline end to end.
 *
 * pg-boss manages its own `pgboss` schema and therefore connects with a role
 * that has schema-create rights (`PGBOSS_DATABASE_URL`, i.e. the migrator in a
 * real instance), never the app role.
 */

export const OUTBOX_DISPATCH_QUEUE = "outbox.dispatch";

export interface WorkerOptions {
  config: AppConfig;
  /** App-role DB used to run the per-tenant dispatch transactions. */
  db: TenantDatabase;
  /** Tenant id provider (stub until T08 tenancy). */
  tenants: () => Promise<string[]>;
  /** Event consumer. Defaults to a structured log line. */
  consume?: OutboxConsumer;
  /** Dispatch schedule (cron). Default: every minute. */
  schedule?: string;
}

export interface RunningWorker {
  boss: PgBoss;
  stop: () => Promise<void>;
}

export async function buildWorker(opts: WorkerOptions): Promise<RunningWorker> {
  const consume: OutboxConsumer =
    opts.consume ??
    (async (message) => {
      // Default consumer: log the delivery. Redaction in logger.ts keeps any
      // PII in the payload out of the logs.
      // eslint-disable-next-line no-console
      console.info(`[outbox] ${message.topic} ${message.id}`);
    });

  const dedup = new Map<string, Set<string>>();
  const boss = new PgBoss(opts.config.pgbossDatabaseUrl);
  boss.on("error", (err: Error) => {
    console.error("[pg-boss]", err);
  });

  await boss.start();
  await boss.createQueue(OUTBOX_DISPATCH_QUEUE);

  await boss.work(OUTBOX_DISPATCH_QUEUE, async () => {
    const tenantIds = await opts.tenants();
    await dispatchAllTenants(opts.db, tenantIds, consume, dedup);
  });

  // Fire on a schedule, and once immediately so a fresh worker drains backlog.
  await boss.schedule(OUTBOX_DISPATCH_QUEUE, opts.schedule ?? "* * * * *");
  await boss.send(OUTBOX_DISPATCH_QUEUE, {});

  return {
    boss,
    async stop() {
      await boss.stop({ graceful: true });
    },
  };
}
