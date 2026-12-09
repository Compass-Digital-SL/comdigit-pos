#!/usr/bin/env node
/**
 * Lint rule (T14 AC): **no floating-point arithmetic for money anywhere in the
 * domain core.** Money is an integer count of minor units held as `bigint`
 * ({@link ../../packages/core/src/money.ts}); a float can only enter by one of a
 * few known-dangerous constructs, which this rule bans in the money-engine
 * source. The `Money` *type* already makes `money + 1` a compile error — this is
 * the belt-and-braces check that catches a float sneaking in through a string or
 * a `Math.*` call before it reaches money.
 *
 * Scope: packages/core/src money-engine files. `rates.ts` is exempt — it converts
 * display *percentages* (plain numbers, never Money) and legitimately uses
 * `Math.round`. Test files are exempt.
 *
 * Run by `pnpm run lint:money` (part of `pnpm verify`). Exit non-zero on a hit.
 */
import { readFileSync, readdirSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const coreSrc = join(here, "..", "..", "packages", "core", "src");

// Files the rule does not police.
const EXEMPT = new Set(["rates.ts"]);

/** Strip comments and string/template literals so matches are real code. */
function stripNonCode(src) {
  let out = "";
  let i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i];
    const d = src[i + 1];
    if (c === "/" && d === "/") {
      while (i < n && src[i] !== "\n") i++;
    } else if (c === "/" && d === "*") {
      i += 2;
      while (i < n && !(src[i] === "*" && src[i + 1] === "/")) i++;
      i += 2;
    } else if (c === '"' || c === "'" || c === "`") {
      const quote = c;
      i++;
      while (i < n && src[i] !== quote) {
        if (src[i] === "\\") i++;
        i++;
      }
      i++;
    } else {
      out += c;
      i++;
    }
  }
  return out;
}

const RULES = [
  { re: /\bparseFloat\b/, msg: "parseFloat is banned in the money engine" },
  { re: /\.toFixed\s*\(/, msg: ".toFixed() is banned in the money engine" },
  { re: /\bMath\.(round|floor|ceil|trunc)\b/, msg: "Math float rounding is banned (use roundRatio/floorDiv on bigint)" },
  // A decimal-point number literal (e.g. 1.5, .25, 3.0) — money is integer-only.
  { re: /(?<![\w.])\d*\.\d+/, msg: "floating-point number literal is banned in the money engine" },
];

const files = readdirSync(coreSrc).filter(
  (f) => f.endsWith(".ts") && !f.endsWith(".test.ts") && !EXEMPT.has(f),
);

const violations = [];
for (const file of files) {
  const raw = readFileSync(join(coreSrc, file), "utf8");
  const code = stripNonCode(raw);
  const lines = code.split("\n");
  lines.forEach((line, idx) => {
    for (const { re, msg } of RULES) {
      if (re.test(line)) violations.push(`packages/core/src/${file}:${idx + 1}  ${msg}`);
    }
  });
}

if (violations.length > 0) {
  console.error("no-float-money: floating-point money operations found:\n");
  for (const v of violations) console.error(`  ${v}`);
  console.error(`\n${violations.length} violation(s). Money must be integer bigint minor units (ADR-0008).`);
  process.exit(1);
}

console.log(`no-float-money: OK (${files.length} money-engine files clean).`);
