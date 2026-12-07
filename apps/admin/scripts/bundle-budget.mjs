/*
 * Per-route JS budget gate (CLAUDE.md §3 / performance-budgets.md: "≤ 200 KB
 * gzipped JS per route"). Reads the Next build manifest, gzips the JS each
 * route loads (shared root + polyfills + the route's own chunks), and fails if
 * any route exceeds the budget. Run after `next build`:
 *   node scripts/bundle-budget.mjs
 */
import { existsSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { gzipSync } from "node:zlib";

const BUDGET_BYTES = 200 * 1024;
const NEXT_DIR = join(process.cwd(), ".next");
const MANIFEST = join(NEXT_DIR, "build-manifest.json");

if (!existsSync(MANIFEST)) {
  console.error(`No build manifest at ${MANIFEST}. Run \`next build\` first.`);
  process.exit(1);
}

const manifest = JSON.parse(readFileSync(MANIFEST, "utf8"));
const shared = [...(manifest.rootMainFiles ?? []), ...(manifest.polyfillFiles ?? [])];
const routes = manifest.pagesChunkGroupBootstrapParams ?? {};

const gzipCache = new Map();
function gzipSize(file) {
  if (!file.endsWith(".js")) return 0;
  if (gzipCache.has(file)) return gzipCache.get(file);
  const path = join(NEXT_DIR, file);
  const size = existsSync(path) ? gzipSync(readFileSync(path)).length : 0;
  gzipCache.set(file, size);
  return size;
}

let failed = false;
const rows = [];
for (const [route, params] of Object.entries(routes)) {
  const files = new Set([...shared, ...(params?.otherChunks ?? [])]);
  let total = 0;
  for (const file of files) total += gzipSize(file);
  const over = total > BUDGET_BYTES;
  if (over) failed = true;
  rows.push({ route, kb: total / 1024, over });
}

if (rows.length === 0) {
  console.error("No routes found in the build manifest — nothing to check.");
  process.exit(1);
}

rows.sort((a, b) => b.kb - a.kb);
console.log(`Per-route JS (gzipped), budget ${BUDGET_BYTES / 1024} KB:`);
for (const { route, kb, over } of rows) {
  console.log(`  ${over ? "✗" : "✓"} ${kb.toFixed(1).padStart(7)} KB  ${route}`);
}

if (failed) {
  console.error("\nOne or more routes exceed the JS budget.");
  process.exit(1);
}
console.log("\nAll routes within budget.");
