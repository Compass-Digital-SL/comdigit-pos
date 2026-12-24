import { resolveModuleSettings } from "@comdigit/modules";
import type { TenantDatabase } from "../db.js";
import { type NearExpiryAlert, scanNearExpiry } from "../modules/inventory/index.js";

/**
 * The near-expiry alert job (T18, PH-5). For each tenant it finds batches that
 * still have stock and fall within the tenant's near-expiry window
 * (`batches-expiry.nearExpiryDays`, default 90) and raises an alert for each — once
 * per batch per threshold, enforced by the alert ledger so a daily run never
 * repeats an alert. Alerts flow to the consumer (notifications arrive with their
 * module; here the default just logs, proving the pipeline end to end).
 *
 * Read-of-settings + idempotent insert per tenant transaction. Tenant discovery is
 * the same injected stub the other jobs use (the shared T08 follow-up).
 */

const BATCHES_MODULE = "batches-expiry";

export interface NearExpiryReport {
  tenantId: string;
  alerts: NearExpiryAlert[];
}

/** Called once per tenant that produced new alerts. Defaults to a structured log. */
export type NearExpiryConsumer = (report: NearExpiryReport) => void | Promise<void>;

/** Resolve the tenant's near-expiry threshold(s) from stored settings (default 90). */
async function nearExpiryDaysFor(tx: Parameters<typeof scanNearExpiry>[0]): Promise<number[]> {
  const rows = (await tx`
    select scope, values from tenant_settings where module_id = ${BATCHES_MODULE}
  `) as unknown as { scope: string; values: Record<string, unknown> | null }[];
  const tenantLayer = rows.find((r) => r.scope === "tenant")?.values;
  const settings = resolveModuleSettings<{ nearExpiryDays: number }>(
    BATCHES_MODULE,
    tenantLayer ? { tenant: tenantLayer } : {},
  );
  return [settings.nearExpiryDays];
}

export async function scanAllTenantsNearExpiry(
  db: TenantDatabase,
  tenantIds: readonly string[],
  onNearExpiry: NearExpiryConsumer,
): Promise<number> {
  let tenantsWithAlerts = 0;
  for (const tenantId of tenantIds) {
    const alerts = await db.runInTenantTx({ tenantId }, async (tx) => {
      const thresholds = await nearExpiryDaysFor(tx);
      const todayRows = (await tx`
        select to_char((now() at time zone 'Asia/Colombo')::date, 'YYYY-MM-DD') as today
      `) as unknown as { today: string }[];
      const asOf = todayRows[0]?.today ?? new Date().toISOString().slice(0, 10);
      return scanNearExpiry(tx, thresholds, asOf);
    });
    if (alerts.length > 0) {
      tenantsWithAlerts++;
      await onNearExpiry({ tenantId, alerts });
    }
  }
  return tenantsWithAlerts;
}
