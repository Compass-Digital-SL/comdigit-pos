import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import type { Sql } from "./client.js";
import { generateSynthetic } from "./synthetic/index.js";
import { provisionTestCustomer, type TestCustomer } from "./testing/index.js";

/** The synthetic generator must do 10k products + 30k barcodes well under 30 s. */
describe("synthetic data generator", () => {
  let customer: TestCustomer;
  let migSql: Sql;

  beforeAll(async () => {
    customer = await provisionTestCustomer({ slug: `syn_${Date.now().toString(36)}` });
    migSql = customer.migrator();
  }, 60_000);

  afterAll(async () => {
    await customer?.cleanup();
  });

  it("generates 10k products + 30k barcodes in under 30 s", async () => {
    const result = await generateSynthetic(migSql, {
      tenantId: uuidv7(),
      products: 10_000,
      barcodesPerProduct: 3,
    });
    expect(result.products).toBe(10_000);
    expect(result.barcodes).toBe(30_000);
    expect(result.ms).toBeLessThan(30_000);

    const prod = await migSql<{ p: number }[]>`SELECT count(*)::int AS p FROM synthetic.products`;
    const barc = await migSql<{ b: number }[]>`SELECT count(*)::int AS b FROM synthetic.barcodes`;
    expect(prod[0]?.p).toBe(10_000);
    expect(barc[0]?.b).toBe(30_000);
  }, 40_000);
});
