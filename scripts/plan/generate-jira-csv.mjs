#!/usr/bin/env node
// Generates docs/plan/jira/jira-import.csv from the task files in docs/plan/tasks.
// Also validates the task files (front matter, ids, dependencies, sizes) and exits non-zero on problems.
// Usage: node scripts/plan/generate-jira-csv.mjs [--check]   (--check validates only, writes nothing)
import { readdirSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const tasksDir = join(root, 'docs', 'plan', 'tasks');
const outFile = join(root, 'docs', 'plan', 'jira', 'jira-import.csv');
const checkOnly = process.argv.includes('--check');

const POINTS = { S: 3, M: 5, L: 8 };
const EPICS = [
  { key: 'M1', name: 'M1 Foundation', version: 'v0.1', summary: 'Repo, tech validation, toolchain, CI, database and API foundations, hosting blueprint and agent v0.' },
  { key: 'M2', name: 'M2 Platform Core', version: 'v0.2', summary: 'Identity, tenancy, RBAC and audit, modules/licence/settings, design system, user management.' },
  { key: 'M3', name: 'M3 Catalog & Stock', version: 'v0.3', summary: 'Catalogue, pricing/tax/MRP engine, catalogue UI, import/export, inventory ledger, serials, batches, transfers and counts.' },
  { key: 'M4', name: 'M4 POS (desktop and phone)', version: 'v0.4', summary: 'Sync server, desktop POS, selling, checkout and card flows, returns, shifts, printing, labels, phone POS, digital receipts.' },
  { key: 'M5', name: 'M5 Back Office, Customers & Purchasing', version: 'v0.5', summary: 'Sales back office and VAT invoices, customers and credit, loyalty, purchasing/GRN, pharmacy compliance, reports, owner dashboard.' },
  { key: 'M6', name: 'M6 Delivery Engine & Fleet', version: 'v0.6', summary: 'Branding and document designer, templates and provisioning tests, fleet agent and console, support tooling.' },
  { key: 'M7', name: 'M7 Hardening & Pilot', version: 'v0.7', summary: 'Observability, performance, security and compliance, resilience and hardware certification, manuals, v1.0 and pilots.' },
  { key: 'R2', name: 'R2 Retail Plus', version: 'v1.1', summary: 'Promotions, gift cards, Store Hub (LAN sync), integrated card payments, WhatsApp Business API, RAMIS e-invoicing, repairs, public API, customer display, Sinhala/Tamil.' },
  { key: 'R3', name: 'R3 Grocery & Supermarket', version: 'v1.2', summary: 'Weighed items and scale barcodes, scale integration, high-volume lanes, grocery template.' },
  { key: 'R4', name: 'R4 Hospitality', version: 'v1.3', summary: 'Menus, modifiers, recipes, tables, kitchen tickets, KDS, waiter phones, restaurant templates.' },
  { key: 'R5', name: 'R5 Commerce', version: 'v1.4', summary: 'Commerce backend, PayHere/COD/bank slip with reconciliation, storefront, fulfilment, headless kit.' },
];

/** Minimal YAML front-matter parser: scalars, quoted strings, inline lists and block lists. */
function parseFrontMatter(text, file) {
  const m = text.match(/^---\r?\n([\s\S]*?)\r?\n---\r?\n/);
  if (!m) throw new Error(`${file}: missing front matter`);
  const data = {};
  let currentKey = null;
  for (const raw of m[1].split(/\r?\n/)) {
    if (!raw.trim()) continue;
    const item = raw.match(/^\s+-\s+(.*)$/);
    if (item && currentKey) {
      data[currentKey].push(unquote(item[1].trim()));
      continue;
    }
    const kv = raw.match(/^([A-Za-z_][\w-]*):\s*(.*)$/);
    if (!kv) throw new Error(`${file}: cannot parse front matter line: ${raw}`);
    const [, key, valueRaw] = kv;
    const value = stripComment(valueRaw.trim());
    if (value === '') {
      data[key] = [];
      currentKey = key;
    } else if (value.startsWith('[') && value.endsWith(']')) {
      const inner = value.slice(1, -1).trim();
      data[key] = inner ? inner.split(',').map((s) => unquote(s.trim())) : [];
      currentKey = null;
    } else {
      data[key] = unquote(value);
      currentKey = null;
    }
  }
  return { data, body: text.slice(m[0].length) };
}

function stripComment(v) {
  if (v.startsWith('"') || v.startsWith("'")) return v;
  const i = v.indexOf(' #');
  return i >= 0 ? v.slice(0, i).trim() : v;
}

function unquote(v) {
  if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) return v.slice(1, -1);
  return v;
}

function section(body, heading) {
  const re = new RegExp(`^## ${heading}\\s*$([\\s\\S]*?)(?=^## |(?![\\s\\S]))`, 'm');
  const m = body.match(re);
  return m ? m[1].trim() : '';
}

/** Convert the markdown we use in task files into Jira wiki-ish plain text. */
function toJiraText(md) {
  return md
    .replace(/^- \[[ x]\] /gm, '* ')
    .replace(/^- /gm, '* ')
    .replace(/^  - /gm, '** ')
    .replace(/\*\*(.+?)\*\*/g, '*$1*')
    .replace(/`([^`]+)`/g, '{{$1}}');
}

function csvCell(v) {
  const s = v == null ? '' : String(v);
  return `"${s.replace(/"/g, '""')}"`;
}

// ---- Load and validate tasks ----
const files = readdirSync(tasksDir).filter((f) => /^T\d\d-.+\.md$/.test(f)).sort();
const tasks = [];
const errors = [];
for (const file of files) {
  const text = readFileSync(join(tasksDir, file), 'utf8');
  let parsed;
  try {
    parsed = parseFrontMatter(text, file);
  } catch (e) {
    errors.push(e.message);
    continue;
  }
  const { data, body } = parsed;
  for (const key of ['id', 'title', 'milestone', 'fix_version', 'size', 'components', 'labels', 'depends_on', 'prerequisites', 'jira', 'branch']) {
    if (!(key in data)) errors.push(`${file}: missing front matter key "${key}"`);
  }
  if (data.id && !file.startsWith(`${data.id}-`)) errors.push(`${file}: id ${data.id} does not match file name`);
  if (data.size && !POINTS[data.size]) errors.push(`${file}: size must be S, M or L`);
  if (data.milestone && !EPICS.some((e) => e.key === data.milestone)) errors.push(`${file}: unknown milestone ${data.milestone}`);
  for (const h of ['Goal', 'Read first', 'Scope', 'Deliverables', 'Acceptance criteria', 'Tests', 'Docs to update']) {
    if (h === 'Deliverables' && data.id === 'T00') continue;
    if (!section(body, h)) errors.push(`${file}: missing or empty section "## ${h}"`);
  }
  tasks.push({ file, ...data, body });
}

const ids = new Set(tasks.map((t) => t.id));
for (let i = 0; i <= 46; i++) {
  const id = `T${String(i).padStart(2, '0')}`;
  if (!ids.has(id)) errors.push(`missing task file for ${id}`);
}
for (const t of tasks) {
  for (const dep of t.depends_on ?? []) {
    if (!ids.has(dep)) errors.push(`${t.file}: depends_on ${dep} does not exist`);
    else if (dep >= t.id) errors.push(`${t.file}: depends_on ${dep} is not an earlier task`);
  }
}

if (errors.length) {
  console.error(`Task file validation failed (${errors.length}):\n- ${errors.join('\n- ')}`);
  process.exit(1);
}

const points = tasks.reduce((sum, t) => sum + POINTS[t.size], 0);
console.log(`Validated ${tasks.length} task files (${points} story points).`);
if (checkOnly) process.exit(0);

// ---- Build CSV ----
const maxComponents = Math.max(1, ...tasks.map((t) => t.components.length));
const maxLabels = Math.max(1, ...tasks.map((t) => t.labels.length + 2));
const header = [
  'Issue Id', 'Issue Type', 'Summary', 'Epic Name', 'Parent Id', 'Fix Version',
  ...Array(maxComponents).fill('Component'), ...Array(maxLabels).fill('Labels'),
  'Story Points', 'Description',
];

const rows = [];
const epicIds = new Map();
EPICS.forEach((epic, i) => {
  const issueId = String(1000 + i);
  epicIds.set(epic.key, issueId);
  rows.push([
    issueId, 'Epic', epic.name, epic.name, '', epic.version,
    ...Array(maxComponents).fill(''), 'comdigit-pos', ...Array(maxLabels - 1).fill(''),
    '', epic.summary,
  ]);
});

tasks.forEach((t, i) => {
  const issueId = String(2000 + i);
  const labels = [...t.labels, 'comdigit-pos', `task-${t.id}`];
  const description = [
    `Task file: docs/plan/tasks/${t.file}`,
    `Branch: ${t.branch}`,
    `Depends on: ${t.depends_on.length ? t.depends_on.join(', ') : 'none'}`,
    t.prerequisites.length ? `Prerequisites (human):\n${t.prerequisites.map((p) => `* ${p}`).join('\n')}` : '',
    `h3. Goal\n${toJiraText(section(t.body, 'Goal'))}`,
    `h3. Acceptance criteria\n${toJiraText(section(t.body, 'Acceptance criteria'))}`,
  ].filter(Boolean).join('\n\n');
  rows.push([
    issueId, 'Story', `${t.id} ${t.title}`, '', epicIds.get(t.milestone), t.fix_version,
    ...t.components, ...Array(maxComponents - t.components.length).fill(''),
    ...labels, ...Array(maxLabels - labels.length).fill(''),
    POINTS[t.size], description,
  ]);
});

const csv = [header, ...rows].map((r) => r.map(csvCell).join(',')).join('\r\n') + '\r\n';
mkdirSync(dirname(outFile), { recursive: true });
writeFileSync(outFile, csv, 'utf8');
console.log(`Wrote ${rows.length} rows (${EPICS.length} epics, ${tasks.length} stories) to ${outFile}`);
