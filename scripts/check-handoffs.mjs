// Fails when a task handoff (docs/plan/handoffs/*.md) is over the 2 KB budget
// set in docs/plan/PROGRESS.md. Handoffs are read by every dependent task, so
// their size is a per-task context cost. Detail belongs in docs/manuals/**.
import { readdirSync, statSync } from "node:fs";
import { join } from "node:path";

const LIMIT = 2048;
const dir = join(import.meta.dirname, "..", "docs", "plan", "handoffs");

const over = readdirSync(dir)
  .filter((f) => f.endsWith(".md"))
  .map((f) => ({ f, size: statSync(join(dir, f)).size }))
  .filter(({ size }) => size > LIMIT);

if (over.length > 0) {
  for (const { f, size } of over) {
    console.error(`handoff over ${LIMIT} B: docs/plan/handoffs/${f} (${size} B)`);
  }
  process.exit(1);
}
