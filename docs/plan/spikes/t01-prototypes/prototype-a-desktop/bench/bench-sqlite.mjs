#!/usr/bin/env node
// T01 Prototype A — desktop SQLite scan→lookup benchmark.
//
// Validates the hot path from docs/architecture/performance-budgets.md:
//   "Scan → line added + totals updated ≤ 50 ms p95 with 100k SKUs / 300k barcodes".
//
// This harness isolates the *storage + index* portion of that budget:
//   1. Load a realistic catalog into SQLite (WAL, synchronous=FULL per ADR-0006).
//   2. Build the in-memory barcode index the POS builds on startup
//      (typed arrays + a Map, per performance-budgets.md "Techniques we rely on").
//   3. Replay N random scans and report lookup latency p50/p95/p99/max for
//      both the in-memory index and a prepared SQLite SELECT.
//
// Engine note: this runs under Node's built-in `node:sqlite` (the same SQLite
// library amalgamation Tauri's rusqlite also wraps). It measures the SQLite
// engine + JS index behaviour on this machine. The Tauri/rusqlite binding
// overhead itself is validated separately once the Rust toolchain is present
// (see ../tauri-app). Numbers here are a floor, not the full in-app figure.
//
// Usage:
//   node bench-sqlite.mjs [--products=100000] [--barcodes=300000]
//                         [--scans=100000] [--db=./bench.db] [--keep]
import { DatabaseSync } from 'node:sqlite';
import { hrtime } from 'node:process';
import { existsSync, rmSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
  }),
);
const N_PRODUCTS = Number(args.products ?? 100_000);
const N_BARCODES = Number(args.barcodes ?? 300_000);
const N_SCANS = Number(args.scans ?? 100_000);
const KEEP = Boolean(args.keep);
const DB_PATH = args.db
  ? String(args.db)
  : join(mkdtempSync(join(tmpdir(), 'comdigit-bench-')), 'bench.db');

function ms(nsBig) {
  return Number(nsBig) / 1e6;
}
function percentile(sortedNs, p) {
  const idx = Math.min(sortedNs.length - 1, Math.floor((p / 100) * sortedNs.length));
  return ms(sortedNs[idx]);
}
function stats(label, timingsNs) {
  const sorted = timingsNs.slice().sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  return {
    label,
    n: sorted.length,
    p50_ms: +percentile(sorted, 50).toFixed(4),
    p95_ms: +percentile(sorted, 95).toFixed(4),
    p99_ms: +percentile(sorted, 99).toFixed(4),
    max_ms: +ms(sorted[sorted.length - 1]).toFixed(4),
  };
}

if (existsSync(DB_PATH)) rmSync(DB_PATH, { force: true });

console.error(
  `[bench] products=${N_PRODUCTS} barcodes=${N_BARCODES} scans=${N_SCANS}\n[bench] db=${DB_PATH}`,
);

const db = new DatabaseSync(DB_PATH);
// Durability + perf pragmas per ADR-0006 (offline-first local SQLite).
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA synchronous = FULL');
db.exec('PRAGMA foreign_keys = ON');
db.exec(`
  CREATE TABLE products (
    id          INTEGER PRIMARY KEY,
    sku         TEXT NOT NULL,
    name        TEXT NOT NULL,
    price_minor INTEGER NOT NULL,
    tax_code    TEXT NOT NULL
  );
  CREATE TABLE barcodes (
    code       TEXT PRIMARY KEY,
    product_id INTEGER NOT NULL REFERENCES products(id)
  );
`);

// ---- 1. Load catalog -------------------------------------------------------
const tInsert0 = hrtime.bigint();
const insProd = db.prepare(
  'INSERT INTO products (id, sku, name, price_minor, tax_code) VALUES (?, ?, ?, ?, ?)',
);
const insBc = db.prepare('INSERT INTO barcodes (code, product_id) VALUES (?, ?)');
const TAX = ['STD', 'ZERO', 'EXEMPT'];
db.exec('BEGIN');
for (let i = 1; i <= N_PRODUCTS; i++) {
  insProd.run(i, `SKU${i.toString().padStart(7, '0')}`, `Product ${i}`, 50 + ((i * 37) % 500_000), TAX[i % 3]);
}
// Each product gets >=1 barcode; the remainder are spread as extra barcodes.
const barcodeList = new Array(N_BARCODES);
for (let j = 0; j < N_BARCODES; j++) {
  const productId = (j % N_PRODUCTS) + 1;
  // EAN-13-like 13-digit numeric code, globally unique.
  const code = (4_600_000_000_000 + j).toString();
  insBc.run(code, productId);
  barcodeList[j] = code;
}
db.exec('COMMIT');
const insertMs = ms(hrtime.bigint() - tInsert0);

// ---- 2. Build in-memory index ---------------------------------------------
// The POS builds this on startup: Map<barcode, productRow>.
const tIdx0 = hrtime.bigint();
const index = new Map();
const rows = db.prepare(`
  SELECT b.code AS code, p.id AS id, p.price_minor AS price_minor, p.tax_code AS tax_code, p.name AS name
  FROM barcodes b JOIN products p ON p.id = b.product_id
`).all();
for (const r of rows) index.set(r.code, r);
const indexBuildMs = ms(hrtime.bigint() - tIdx0);

// ---- 3. Replay random scans -----------------------------------------------
// Precompute random scan order (not timed) to avoid RNG noise in the loop.
const scanCodes = new Array(N_SCANS);
for (let s = 0; s < N_SCANS; s++) {
  scanCodes[s] = barcodeList[(Math.random() * N_BARCODES) | 0];
}

// 3a. In-memory index lookup (the production hot path).
const memTimings = new BigInt64Array(N_SCANS);
let checksum = 0;
for (let s = 0; s < N_SCANS; s++) {
  const t0 = hrtime.bigint();
  const hit = index.get(scanCodes[s]);
  const t1 = hrtime.bigint();
  memTimings[s] = t1 - t0;
  checksum += hit.price_minor;
}

// 3b. Prepared SQLite SELECT (fallback path / cold lookup).
const selBc = db.prepare(`
  SELECT p.id, p.price_minor, p.tax_code, p.name
  FROM barcodes b JOIN products p ON p.id = b.product_id
  WHERE b.code = ?
`);
const SQL_SCANS = Math.min(N_SCANS, 50_000);
const sqlTimings = new BigInt64Array(SQL_SCANS);
for (let s = 0; s < SQL_SCANS; s++) {
  const t0 = hrtime.bigint();
  const hit = selBc.get(scanCodes[s]);
  const t1 = hrtime.bigint();
  sqlTimings[s] = t1 - t0;
  checksum += hit.id;
}

const qc = db.prepare('PRAGMA quick_check').get();
db.close();
if (!KEEP) rmSync(DB_PATH, { force: true });

const result = {
  machine: { node: process.version, platform: process.platform, arch: process.arch },
  dataset: { products: N_PRODUCTS, barcodes: N_BARCODES, scans: N_SCANS },
  load: { insert_ms: +insertMs.toFixed(1), index_build_ms: +indexBuildMs.toFixed(1), index_entries: index.size },
  lookup: [stats('in_memory_index', memTimings), stats('sqlite_prepared_select', sqlTimings)],
  quick_check: qc['quick_check'] ?? qc,
  checksum,
};
console.log(JSON.stringify(result, null, 2));

const mem = result.lookup[0];
const verdict = mem.p95_ms <= 50 ? 'PASS' : 'FAIL';
console.error(
  `\n[bench] load: insert ${result.load.insert_ms}ms, index ${result.load.index_build_ms}ms (${index.size} entries)` +
    `\n[bench] in-memory lookup p95=${mem.p95_ms}ms p99=${mem.p99_ms}ms max=${mem.max_ms}ms` +
    `\n[bench] budget scan→lookup ≤50ms p95: ${verdict}` +
    `\n[bench] quick_check: ${result.quick_check}`,
);
