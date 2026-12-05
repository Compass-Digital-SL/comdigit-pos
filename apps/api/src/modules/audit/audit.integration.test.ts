import type { Sql } from "@comdigit/db";
import { asTenant, provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { TenantTx } from "../../db.js";
import { record, verifyChain } from "./service.js";

/**
 * T09 acceptance for the audit log against a real Postgres 18: the app role can
 * neither UPDATE nor DELETE `audit_log` (append-only), a well-formed chain
 * verifies, and a row tampered with out-of-band (via the owning migrator role,
 * since the app role cannot) is detected by the verification job.
 */

let customer: TestCustomer;
let appSql: Sql;
let migratorSql: Sql;
const tenantId = uuidv7();

async function recordEntry(action: string, entityId: string): Promise<void> {
  await asTenant(appSql, tenantId, (tx) =>
    record(tx as unknown as TenantTx, tenantId, {
      action,
      entityType: "test",
      entityId,
      actorUserId: "tester",
      afterSummary: { note: `did ${action}` },
    }),
  );
}

beforeAll(async () => {
  customer = await provisionTestCustomer();
  appSql = customer.app();
  migratorSql = customer.migrator();
  // A minimal tenant row so the hash chain is scoped to a real tenant id.
  await asTenant(
    appSql,
    tenantId,
    (tx) =>
      tx`INSERT INTO tenants (id, tenant_id, name) VALUES (${tenantId}, ${tenantId}, 'Audit Co')`,
  );
  await recordEntry("sales.void", "sale-1");
  await recordEntry("price.override", "line-2");
  await recordEntry("cash.no_sale", "drawer-3");
}, 60_000);

afterAll(async () => {
  await customer?.cleanup();
});

describe("append-only grants", () => {
  it("the app role cannot UPDATE audit_log", async () => {
    await expect(
      asTenant(appSql, tenantId, (tx) => tx`update audit_log set action = 'tampered'`),
    ).rejects.toThrow();
  });

  it("the app role cannot DELETE from audit_log", async () => {
    await expect(asTenant(appSql, tenantId, (tx) => tx`delete from audit_log`)).rejects.toThrow();
  });
});

describe("hash chain", () => {
  it("verifies an untampered chain", async () => {
    const result = await asTenant(appSql, tenantId, (tx) => verifyChain(tx as unknown as TenantTx));
    expect(result.ok).toBe(true);
    expect(result.checked).toBe(3);
    expect(result.brokenAtRowVersion).toBeNull();
  });

  it("detects a row edited out-of-band (via the owning role)", async () => {
    // The app role cannot mutate the log, so simulate tampering as the migrator
    // (table owner) with the tenant GUC set, then re-verify. (Editing a row also
    // trips the row_version trigger, reordering the chain — extra tamper
    // evidence — so the break surfaces at the first out-of-order row, not
    // necessarily the edited one.)
    await asTenant(
      migratorSql,
      tenantId,
      (tx) =>
        tx`update audit_log set action = 'reports.view'
           where row_version = (select min(row_version) from audit_log)`,
    );

    const result = await asTenant(appSql, tenantId, (tx) => verifyChain(tx as unknown as TenantTx));
    expect(result.ok).toBe(false);
    expect(result.brokenAtRowVersion).not.toBeNull();
  });
});
