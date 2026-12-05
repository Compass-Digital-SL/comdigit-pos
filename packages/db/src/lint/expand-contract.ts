import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";

/**
 * Expand/contract migration lint (ADR-0008, CLAUDE.md "migrations are
 * expand/contract only"). A destructive change — dropping or renaming a column
 * or table — must never ship in the same release that stops using the old
 * shape, or it breaks the previous API version and N-1 POS clients.
 *
 * Convention markers:
 *   - A migration whose filename ends with `.contract.sql` is a *contract*
 *     migration: it ships one release later, once no N-1 client remains.
 *   - Each destructive statement in a contract migration must carry an inline
 *     `--@contract-ok: <reason>` marker on the statement or a line above it,
 *     stating why the old shape is now safe to remove.
 *   - Destructive statements in any other (expand) migration are rejected.
 */

const DESTRUCTIVE: { re: RegExp; what: string }[] = [
  { re: /\bDROP\s+TABLE\b/i, what: "DROP TABLE" },
  { re: /\bDROP\s+COLUMN\b/i, what: "DROP COLUMN" },
  { re: /\bALTER\s+TABLE\b[\s\S]*?\bRENAME\s+COLUMN\b/i, what: "RENAME COLUMN" },
  { re: /\bALTER\s+TABLE\b[\s\S]*?\bRENAME\s+TO\b/i, what: "RENAME TABLE" },
];

const MARKER = /--@contract-ok:/i;

export interface Violation {
  file: string;
  line: number;
  op: string;
  reason: string;
}

/** Split SQL into statements while tracking the 1-based start line of each. */
function statements(sql: string): { text: string; line: number }[] {
  const out: { text: string; line: number }[] = [];
  let buf = "";
  let startLine = 1;
  let line = 1;
  for (let i = 0; i < sql.length; i++) {
    const ch = sql[i];
    if (buf.trim() === "") startLine = line;
    buf += ch;
    if (ch === "\n") line++;
    if (ch === ";") {
      out.push({ text: buf, line: startLine });
      buf = "";
    }
  }
  if (buf.trim() !== "") out.push({ text: buf, line: startLine });
  return out;
}

export function lintSql(file: string, sql: string): Violation[] {
  const isContract = file.endsWith(".contract.sql");
  const violations: Violation[] = [];
  for (const stmt of statements(sql)) {
    for (const d of DESTRUCTIVE) {
      if (!d.re.test(stmt.text)) continue;
      if (!isContract) {
        violations.push({
          file,
          line: stmt.line,
          op: d.what,
          reason:
            `${d.what} is a destructive (contract) change — it may only appear in a ` +
            "`*.contract.sql` migration shipped a release after the column/table " +
            "stopped being used.",
        });
      } else if (!MARKER.test(stmt.text)) {
        violations.push({
          file,
          line: stmt.line,
          op: d.what,
          reason: `${d.what} in a contract migration must carry a '--@contract-ok: <reason>' marker.`,
        });
      }
    }
  }
  return violations;
}

/** Lint every `.sql` file in a migrations directory. */
export function lintMigrationsDir(dir: string): Violation[] {
  const violations: Violation[] = [];
  for (const f of readdirSync(dir)
    .filter((f) => f.endsWith(".sql"))
    .sort()) {
    violations.push(...lintSql(f, readFileSync(join(dir, f), "utf8")));
  }
  return violations;
}
