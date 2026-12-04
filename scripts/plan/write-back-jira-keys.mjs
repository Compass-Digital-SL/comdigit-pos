#!/usr/bin/env node
// After importing docs/plan/jira/jira-import.csv into Jira, export the CDPOS issues to CSV
// (columns must include "Issue key" and "Summary") and run:
//   node scripts/plan/write-back-jira-keys.mjs path/to/jira-export.csv
// Each task file whose story summary starts with its id (e.g. "T13 Catalog model and API")
// gets `jira: CDPOS-<n>`. The `<jira>` placeholder in `branch:` stays; sessions replace it per CLAUDE.md.
import { readFileSync, writeFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tasksDir = join(root, 'docs', 'plan', 'tasks');
const exportFile = process.argv[2];
if (!exportFile) {
  console.error('Usage: node scripts/plan/write-back-jira-keys.mjs <jira-export.csv>');
  process.exit(1);
}

function parseCsv(text) {
  const rows = [];
  let row = [];
  let cell = '';
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { cell += '"'; i++; }
      else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(cell); cell = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(cell); rows.push(row); row = []; cell = '';
    } else cell += c;
  }
  if (cell || row.length) { row.push(cell); rows.push(row); }
  return rows.filter((r) => r.some((v) => v !== ''));
}

const [header, ...rows] = parseCsv(readFileSync(exportFile, 'utf8').replace(/^﻿/, ''));
const keyCol = header.findIndex((h) => /^issue key$/i.test(h.trim()));
const sumCol = header.findIndex((h) => /^summary$/i.test(h.trim()));
if (keyCol < 0 || sumCol < 0) {
  console.error('Export must contain "Issue key" and "Summary" columns.');
  process.exit(1);
}

const keys = new Map();
for (const r of rows) {
  const m = r[sumCol]?.match(/^(T\d\d)\b/);
  if (m) keys.set(m[1], r[keyCol].trim());
}

let updated = 0;
for (const file of readdirSync(tasksDir).filter((f) => /^T\d\d-.+\.md$/.test(f))) {
  const id = file.slice(0, 3);
  const key = keys.get(id);
  if (!key) { console.warn(`No Jira issue found for ${id}`); continue; }
  const path = join(tasksDir, file);
  const text = readFileSync(path, 'utf8');
  const next = text.replace(/^jira: .*$/m, `jira: ${key}`);
  if (next !== text) { writeFileSync(path, next); updated++; }
}
console.log(`Updated ${updated} task files with Jira keys.`);
