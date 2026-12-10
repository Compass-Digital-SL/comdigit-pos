import { type Sql, seedDemoTenant } from "@comdigit/db";
import { provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

/**
 * T17 performance acceptance: a single stock-level lookup for one location must
 * be ≤ 20 ms p95 with 100k variants carrying a level. The lookup rides the unique
 * index (tenant_id, variant_id, location_id), so it is an index probe regardless
 * of catalogue size. Latency is measured on a tenant-scoped connection (the same
 * query the service issues), excluding HTTP overhead.
 *
 * The full 100k set runs only when RUN_INVENTORY_PERF=1 (it provisions a database
 * and bulk-loads 100k products/variants/levels); otherwise a smaller set runs so
 * the suite stays fast by default. EXPLAIN is asserted to use the index.
 */

const FULL = process.env.RUN_INVENTORY_PERF === "1";
const N = FULL ? 100_000 : 5_000;

let customer: TestCustomer;
let appSql: Sql;
const tenant = uuidv7();
let mainLocation = "";
let variantIds: string[] = [];

async function asTenant<T>(fn: (tx: Sql) => Promise<T>): Promise<T> {
  const reserved = await appSql.reserve();
  try {
    await reserved`begin`;
    await reserved`select set_config('app.tenant_id', ${tenant}, true)`;
    const out = await fn(reserved as unknown as Sql);
    await reserved`commit`;
    return out;
  } finally {
    reserved.release();
  }
}

beforeAll(async () => {
  customer = await provisionTestCustomer();
  appSql = customer.app();
  const seeded = await seedDemoTenant(appSql, {
    tenantId: tenant,
    name: "Perf Shop",
    members: [],
  });
  mainLocation = seeded.locationIdsByCode.MAIN as string;

  await asTenant(async (tx) => {
    await tx`
      insert into products (tenant_id, sku, name)
      select ${tenant}, 'P' || g, 'Product ' || g from generate_series(1, ${N}) g
    `;
    await tx`
      insert into variants (tenant_id, product_id, sku, is_default)
      select tenant_id, id, sku || '-V', true from products
    `;
    await tx`
      insert into stock_levels (tenant_id, variant_id, location_id, qty_milli, avg_cost_minor)
      select tenant_id, id, ${mainLocation}, 1000, 100 from variants
    `;
    await tx`analyze stock_levels`;
  });

  variantIds = (
    (await asTenant(
      (tx) => tx`select id from variants order by random() limit 300`,
    )) as unknown as { id: string }[]
  ).map((r) => r.id);
}, 300_000);

afterAll(async () => {
  await customer?.cleanup();
});

describe(`stock-level lookup at ${N} variants`, () => {
  it("uses the unique index (EXPLAIN)", async () => {
    const plan = (await asTenant(
      (tx) => tx`
        explain (format text)
        select qty_milli from stock_levels
        where variant_id = ${variantIds[0] as string} and location_id = ${mainLocation}
      `,
    )) as unknown as { "QUERY PLAN": string }[];
    const text = plan.map((r) => r["QUERY PLAN"]).join("\n");
    expect(/Index|idx|_key/.test(text)).toBe(true);
  });

  it("is ≤ 20 ms p95", async () => {
    const samples: number[] = [];
    await asTenant(async (tx) => {
      // Warm up.
      for (let i = 0; i < 20; i++) {
        await tx`select qty_milli from stock_levels where variant_id = ${variantIds[i % variantIds.length] as string} and location_id = ${mainLocation}`;
      }
      for (const id of variantIds) {
        const t0 = performance.now();
        await tx`select qty_milli from stock_levels where variant_id = ${id} and location_id = ${mainLocation}`;
        samples.push(performance.now() - t0);
      }
    });
    samples.sort((a, b) => a - b);
    const p95 = samples[Math.floor(samples.length * 0.95)] as number;
    // eslint-disable-next-line no-console
    console.info(`[inventory-perf] N=${N} p95=${p95.toFixed(3)}ms`);
    expect(p95).toBeLessThanOrEqual(20);
  });
});
