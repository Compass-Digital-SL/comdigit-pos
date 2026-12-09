import { performance } from "node:perf_hooks";
import { uuidv7 } from "uuidv7";
import type { Sql } from "../client.js";

/**
 * Synthetic data generator **skeleton**. It fills a dedicated `synthetic` schema
 * with product-like and barcode-like rows at scale, to exercise bulk-load
 * throughput and, later (T42), to build the 100k/300k performance data set.
 *
 * It deliberately uses its own tables, not the real catalog tables (`products`,
 * `barcodes` — owned by T13). T42 repoints it at those once they exist; the
 * mechanism (client-generated UUIDv7 ids, chunked multi-row inserts) is what is
 * proven here. Must do 10k products + 30k barcodes well under 30 s.
 *
 * Run as the migrator role (it creates the schema/tables).
 */

export interface SyntheticOptions {
  tenantId: string;
  products: number;
  /** Barcodes per product (default 3 → 30k for 10k products). */
  barcodesPerProduct?: number;
  /** Multi-row insert chunk size. */
  chunkSize?: number;
}

export interface SyntheticResult {
  products: number;
  barcodes: number;
  ms: number;
}

const SCHEMA_SQL = /* sql */ `
CREATE SCHEMA IF NOT EXISTS synthetic;

CREATE TABLE IF NOT EXISTS synthetic.products (
  id          uuid PRIMARY KEY,
  tenant_id   uuid NOT NULL,
  name        text NOT NULL,
  sku         text NOT NULL,
  price_minor bigint NOT NULL
);

CREATE TABLE IF NOT EXISTS synthetic.barcodes (
  id         uuid PRIMARY KEY,
  tenant_id  uuid NOT NULL,
  product_id uuid NOT NULL,
  code       text NOT NULL
);
`;

/** Generate the synthetic data set. Truncates any previous run first. */
export async function generateSynthetic(
  sql: Sql,
  opts: SyntheticOptions,
): Promise<SyntheticResult> {
  const barcodesPer = opts.barcodesPerProduct ?? 3;
  const chunkSize = opts.chunkSize ?? 2_000;
  const start = performance.now();

  await sql.unsafe(SCHEMA_SQL);
  await sql`TRUNCATE synthetic.products, synthetic.barcodes`;

  const products: {
    id: string;
    tenant_id: string;
    name: string;
    sku: string;
    price_minor: number;
  }[] = [];
  const barcodes: { id: string; tenant_id: string; product_id: string; code: string }[] = [];

  for (let i = 0; i < opts.products; i++) {
    const id = uuidv7();
    products.push({
      id,
      tenant_id: opts.tenantId,
      name: `Product ${i}`,
      sku: `SKU-${i.toString().padStart(7, "0")}`,
      price_minor: 100 + ((i * 37) % 500_000),
    });
    for (let b = 0; b < barcodesPer; b++) {
      barcodes.push({
        id: uuidv7(),
        tenant_id: opts.tenantId,
        product_id: id,
        // 13-digit numeric, deterministic and unique across the run.
        code: (4_000_000_000_000 + i * barcodesPer + b).toString(),
      });
    }
  }

  for (let i = 0; i < products.length; i += chunkSize) {
    const chunk = products.slice(i, i + chunkSize);
    await sql`INSERT INTO synthetic.products ${sql(chunk, "id", "tenant_id", "name", "sku", "price_minor")}`;
  }
  for (let i = 0; i < barcodes.length; i += chunkSize) {
    const chunk = barcodes.slice(i, i + chunkSize);
    await sql`INSERT INTO synthetic.barcodes ${sql(chunk, "id", "tenant_id", "product_id", "code")}`;
  }

  return { products: products.length, barcodes: barcodes.length, ms: performance.now() - start };
}

// --- Real catalog loader (T13 search performance) --------------------------

const NAME_WORDS = [
  "Paracetamol",
  "Amoxicillin",
  "Shampoo",
  "Cable",
  "Battery",
  "Notebook",
  "Charger",
  "Vitamin",
  "Lotion",
  "Adapter",
  "Keyboard",
  "Syrup",
  "Tablet",
  "Lipstick",
  "Hammer",
];
const NAME_SUFFIX = [
  "500mg",
  "Blue",
  "XL",
  "Pro",
  "Mini",
  "Plus",
  "100ml",
  "2024",
  "Classic",
  "Red",
];

export interface CatalogLoadOptions {
  tenantId: string;
  products: number;
  chunkSize?: number;
}

/**
 * Bulk-load the **real** `products` table with varied, searchable names for the
 * T13 search-performance test (≤ 50 ms p95 over 100k products with index use).
 * Runs under the tenant GUC so RLS is satisfied; names draw from a small word
 * list so a trigram ILIKE search returns a realistic subset. Returns timing.
 */
export async function loadSyntheticCatalog(
  sql: Sql,
  opts: CatalogLoadOptions,
): Promise<SyntheticResult> {
  const chunkSize = opts.chunkSize ?? 2_000;
  const start = performance.now();

  const rows: { id: string; tenant_id: string; sku: string; name: string }[] = [];
  for (let i = 0; i < opts.products; i++) {
    const word = NAME_WORDS[i % NAME_WORDS.length];
    const suffix = NAME_SUFFIX[(i * 7) % NAME_SUFFIX.length];
    rows.push({
      id: uuidv7(),
      tenant_id: opts.tenantId,
      sku: `SKU-${i.toString().padStart(7, "0")}`,
      name: `${word} ${suffix} ${i}`,
    });
  }

  await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.tenant_id', ${opts.tenantId}, true)`;
    for (let i = 0; i < rows.length; i += chunkSize) {
      const chunk = rows.slice(i, i + chunkSize);
      await tx`INSERT INTO products ${tx(chunk, "id", "tenant_id", "sku", "name")}`;
    }
  });

  return { products: rows.length, barcodes: 0, ms: performance.now() - start };
}
