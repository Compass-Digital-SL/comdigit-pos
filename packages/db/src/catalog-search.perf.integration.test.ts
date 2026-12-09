import { performance } from "node:perf_hooks";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "./client.js";
import { loadSyntheticCatalog } from "./synthetic/index.js";
import { provisionTestCustomer, type TestCustomer } from "./testing/index.js";

/**
 * T13 acceptance: product search must stay ≤ 50 ms p95 over 100k products, with
 * EXPLAIN showing an index scan (the pg_trgm GIN indexes on name/SKU). This runs
 * the same accent-insensitive trigram query the catalog service issues, under
 * the tenant GUC (so RLS applies, as in production), against a freshly loaded
 * 100k-product tenant.
 */
describe("catalog search performance (100k products)", () => {
  let customer: TestCustomer;
  let appSql: Sql;
  const tenantId = uuidv7();

  beforeAll(async () => {
    customer = await provisionTestCustomer({ slug: `cat_${Date.now().toString(36)}` });
    appSql = customer.app();
    const result = await loadSyntheticCatalog(appSql, { tenantId, products: 100_000 });
    expect(result.products).toBe(100_000);
    // ANALYZE so the planner has fresh stats for the trigram indexes.
    await customer.migrator()`ANALYZE products`;
  }, 180_000);

  afterAll(async () => {
    await customer?.cleanup();
  });

  it("answers a search in ≤ 50 ms p95 using a trigram index", async () => {
    const norm = "sku-0000042"; // selective; exercises the search trigram index
    const pattern = `%${norm}%`;
    const runSearch = (tx: Sql) => tx`
      select id, sku, name, similarity(search_text, ${norm}) as rank
      from products
      where archived_at is null and search_text like ${pattern}
      order by rank desc, name asc
      limit 20
    `;

    const timings: number[] = [];
    let found = 0;
    let planText = "";
    await appSql.begin(async (tx) => {
      await tx`select set_config('app.tenant_id', ${tenantId}, true)`;

      // EXPLAIN with a literal pattern proves the GIN index on search_text is used
      // (the service issues the same shape as a bound value under a custom plan).
      const plan = (await tx`
        EXPLAIN select id, sku, name from products
        where archived_at is null and search_text like '%sku-0000042%'
        limit 20
      `) as unknown as Record<string, string>[];
      planText = plan.map((r) => Object.values(r)[0]).join("\n");

      // Warm up, then measure 40 runs.
      await runSearch(tx as unknown as Sql);
      for (let i = 0; i < 40; i++) {
        const start = performance.now();
        const rows = (await runSearch(tx as unknown as Sql)) as unknown as unknown[];
        timings.push(performance.now() - start);
        found = rows.length;
      }
    });

    expect(found).toBeGreaterThan(0);
    // EXPLAIN shows an index scan on the trigram index (not a sequential scan).
    expect(planText.toLowerCase()).toMatch(/index scan|bitmap/);
    expect(planText).toMatch(/products_search_trgm_idx/);

    timings.sort((a, b) => a - b);
    const p95 = timings[Math.floor(timings.length * 0.95)] ?? timings[timings.length - 1] ?? 0;
    expect(p95).toBeLessThanOrEqual(50);
  }, 120_000);
});
