import { PgBoss } from "pg-boss";
import type { AppConfig } from "../config.js";
import type { TenantDatabase } from "../db.js";
import type { OutboxConsumer } from "../outbox.js";
import { dispatchAllTenants } from "./dispatcher.js";
import { type NearExpiryConsumer, scanAllTenantsNearExpiry } from "./near-expiry.js";
import { type StockDriftConsumer, verifyAllTenantsStock } from "./stock-verify.js";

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
export const STOCK_VERIFY_QUEUE = "inventory.verify";
export const NEAR_EXPIRY_QUEUE = "inventory.near-expiry";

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
  /** Stock-level verification schedule (cron). Default: nightly at 03:00. */
  verifySchedule?: string;
  /** Alert consumer for stock drift. Defaults to a structured log line. */
  onStockDrift?: StockDriftConsumer;
  /** Near-expiry scan schedule (cron). Default: daily at 04:00. */
  nearExpirySchedule?: string;
  /** Consumer for near-expiry alerts. Defaults to a structured log line. */
  onNearExpiry?: NearExpiryConsumer;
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

  // Nightly stock-level verification with a drift alert (T17). Scheduled only —
  // no immediate run (it scans every level and is not latency-sensitive).
  const onStockDrift: StockDriftConsumer =
    opts.onStockDrift ??
    ((report) => {
      console.warn(
        `[inventory.verify] tenant ${report.tenantId}: ${report.drift.length} drifted of ${report.checked} levels`,
      );
    });
  await boss.createQueue(STOCK_VERIFY_QUEUE);
  await boss.work(STOCK_VERIFY_QUEUE, async () => {
    const tenantIds = await opts.tenants();
    await verifyAllTenantsStock(opts.db, tenantIds, onStockDrift);
  });
  await boss.schedule(STOCK_VERIFY_QUEUE, opts.verifySchedule ?? "0 3 * * *");

  // Daily near-expiry scan with an alert per newly near-expiry batch (T18, PH-5).
  // Idempotent via the alert ledger, so a repeated run raises nothing new.
  const onNearExpiry: NearExpiryConsumer =
    opts.onNearExpiry ??
    ((report) => {
      console.warn(
        `[inventory.near-expiry] tenant ${report.tenantId}: ${report.alerts.length} batch(es) nearing expiry`,
      );
    });
  await boss.createQueue(NEAR_EXPIRY_QUEUE);
  await boss.work(NEAR_EXPIRY_QUEUE, async () => {
    const tenantIds = await opts.tenants();
    await scanAllTenantsNearExpiry(opts.db, tenantIds, onNearExpiry);
  });
  await boss.schedule(NEAR_EXPIRY_QUEUE, opts.nearExpirySchedule ?? "0 4 * * *");

  return {
    boss,
    async stop() {
      await boss.stop({ graceful: true });
    },
  };
}
