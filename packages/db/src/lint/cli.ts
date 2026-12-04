import { fileURLToPath } from "node:url";
import { lintMigrationsDir } from "./expand-contract.js";

/**
 * CLI entry (built: `node dist/lint/cli.js`, or `pnpm --filter db lint:migrations`).
 * The primary CI gate is the Vitest suite (`expand-contract.test.ts`), which
 * runs under `pnpm verify`; this script is for local/manual use. Exit 1 on any
 * violation.
 */
const defaultDir = fileURLToPath(new URL("../../migrations/", import.meta.url));
const dir = process.argv[2] ?? defaultDir;
const violations = lintMigrationsDir(dir);

if (violations.length === 0) {
  console.log(`expand/contract lint: OK (${dir})`);
  process.exit(0);
}

for (const v of violations) {
  console.error(`${v.file}:${v.line}  ${v.op}  — ${v.reason}`);
}
console.error(`\nexpand/contract lint: ${violations.length} violation(s).`);
process.exit(1);
