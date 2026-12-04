#!/usr/bin/env node
// T01 Prototype A — crash-durability smoke test.
//
// Acceptance criterion (T01): "5 hard power-offs during inserts leave the
// SQLite DB passing quick_check, with the journal consistent."
//
// HONEST SCOPE: a software harness can only kill the *process* (SIGKILL /
// taskkill /F) mid-transaction. That proves SQLite's WAL + rollback recovery
// is crash-consistent at the process level, which is what the app controls.
// It does NOT prove durability against true power loss, because that also
// depends on the disk honouring FLUSH (ADR-0006 is explicit: "completed sales
// survive a power cut WHEN THE DISK HONOURS FLUSH COMMANDS"). Real hard
// power-pulls on reference hardware are T44 (>=50 pulls per device).
//
// What this validates: after N abrupt kills during a WAL+synchronous=FULL
// insert workload, the DB still opens, PRAGMA quick_check = ok, and no torn
// row is visible (every committed sale row is complete).
//
// Usage: node power-pull.mjs [--rounds=5] [--db=./pull.db]
import { DatabaseSync } from 'node:sqlite';
import { spawn } from 'node:child_process';
import { existsSync, rmSync, writeFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const args = Object.fromEntries(
  process.argv.slice(2).map((a) => {
    const [k, v] = a.replace(/^--/, '').split('=');
    return [k, v ?? true];
  }),
);
const ROUNDS = Number(args.rounds ?? 5);
const DB_PATH = args.db ? String(args.db) : join(mkdtempSync(join(tmpdir(), 'comdigit-pull-')), 'pull.db');
const WORKER = join(here, '_pull-worker.mjs');

// Child worker: opens the DB with the durable pragmas and inserts "sales"
// (one row per committed transaction) forever until killed.
writeFileSync(
  WORKER,
  `import { DatabaseSync } from 'node:sqlite';
const db = new DatabaseSync(process.argv[2]);
db.exec('PRAGMA journal_mode = WAL');
db.exec('PRAGMA synchronous = FULL');
db.exec('CREATE TABLE IF NOT EXISTS sales (id INTEGER PRIMARY KEY, receipt_no INTEGER NOT NULL, total_minor INTEGER NOT NULL, payload TEXT NOT NULL)');
const ins = db.prepare('INSERT INTO sales (receipt_no, total_minor, payload) VALUES (?, ?, ?)');
const start = db.prepare('SELECT COALESCE(MAX(receipt_no),0) AS m FROM sales').get().m;
let n = start;
process.stdout.write('ready\\n');
for (;;) {
  n++;
  // one committed sale per iteration (implicit txn per statement under FULL)
  ins.run(n, 1000 + (n % 50000), 'x'.repeat(200));
}
`,
);

function killDelayMs() {
  return 60 + Math.floor(Math.random() * 240); // 60-300ms into the insert storm
}

async function runRound(round) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [WORKER, DB_PATH], { stdio: ['ignore', 'pipe', 'inherit'] });
    let killed = false;
    const doKill = () => {
      if (killed) return;
      killed = true;
      // Abrupt, no cleanup — the closest a process can get to a power cut.
      if (process.platform === 'win32') {
        spawn('taskkill', ['/PID', String(child.pid), '/F', '/T']);
      } else {
        child.kill('SIGKILL');
      }
    };
    // Arm the kill as soon as the worker signals ready; but never depend on
    // that line arriving — a hard fallback guarantees the round always kills
    // and resolves even if the child stalls before emitting 'ready'.
    child.stdout.once('data', () => setTimeout(doKill, killDelayMs()));
    setTimeout(doKill, 2000);
    child.on('exit', () => {
      // Recovery check: reopen, quick_check, confirm no torn rows.
      const db = new DatabaseSync(DB_PATH);
      const qc = db.prepare('PRAGMA quick_check').get()['quick_check'];
      const ic = db.prepare('PRAGMA integrity_check').get()['integrity_check'];
      const cnt = db.prepare('SELECT COUNT(*) AS c FROM sales').get().c;
      // Every committed row must be complete: no NULLs, payload intact.
      const torn = db
        .prepare("SELECT COUNT(*) AS c FROM sales WHERE receipt_no IS NULL OR total_minor IS NULL OR LENGTH(payload) <> 200")
        .get().c;
      db.close();
      console.log(
        `round ${round}: quick_check=${qc} integrity=${ic} rows=${cnt} torn=${torn}`,
      );
      resolve({ qc, ic, cnt, torn });
    });
  });
}

if (existsSync(DB_PATH)) rmSync(DB_PATH, { force: true });
console.error(`[power-pull] ${ROUNDS} abrupt kills during WAL+FULL inserts\n[power-pull] db=${DB_PATH}`);

let allOk = true;
let prevCnt = 0;
for (let r = 1; r <= ROUNDS; r++) {
  const res = await runRound(r);
  if (res.qc !== 'ok' || res.ic !== 'ok' || res.torn !== 0) allOk = false;
  if (res.cnt < prevCnt) allOk = false; // committed rows must never go backwards
  prevCnt = res.cnt;
}

rmSync(WORKER, { force: true });
rmSync(DB_PATH, { force: true });
rmSync(`${DB_PATH}-wal`, { force: true });
rmSync(`${DB_PATH}-shm`, { force: true });

console.error(`\n[power-pull] VERDICT: ${allOk ? 'PASS' : 'FAIL'} (process-crash consistency; true power-loss is T44)`);
process.exit(allOk ? 0 : 1);
