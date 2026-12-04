# Prototype A — desktop (Tauri 2 + native SQLite + RAW print)

Validates the riskiest desktop claims: the POS hot path (scan → lookup) at
100k SKUs / 300k barcodes, SQLite crash durability (ADR-0006), and our own
RAW-print path over the Windows spooler (ADR-0012).

## What is here
| Path | What it does | Runs with |
|---|---|---|
| `bench/bench-sqlite.mjs` | Load 100k/300k, build the in-memory index, replay scans, report p50/p95/p99. | **Node 24+ only** (`node:sqlite`). Runnable today. |
| `bench/power-pull.mjs` | 5 abrupt process kills during WAL+FULL inserts, then `quick_check`. | Node 24+. Runnable today. |
| `bench/results/` | Captured results from this machine. | — |
| `native-rust/` | The same bench on **rusqlite** + the `raw_print` Windows-spooler function. | Rust toolchain. |

## Results captured (this session)
Machine: dev PC (x64), **not** the reference Celeron N4020 — see the caveat in
`bench/results/2026-12-04-devpc.json`. Re-measure on reference hardware in T44.

```
node bench-sqlite.mjs          # 100k products / 300k barcodes / 100k scans
  load: insert 2055ms, index 680ms (300000 entries)
  in-memory lookup   p95 = 0.0011 ms   p99 = 0.0015 ms   max = 0.19 ms
  sqlite prepared    p95 = 0.0437 ms   p99 = 0.0595 ms   max = 19.2 ms
  quick_check: ok    -> budget scan->lookup <=50ms p95: PASS

node power-pull.mjs            # 5 abrupt kills mid-insert
  round 1..5: quick_check=ok integrity=ok torn=0, committed rows monotonic
  -> VERDICT: PASS (process-crash consistency)
```

Even on fast hardware the margin on the in-memory path is ~4 orders of
magnitude, so a 10–50× slower reference CPU still clears 50 ms comfortably.

## Honest scope / what is NOT proven here
- **Engine:** `node:sqlite` wraps the same SQLite amalgamation as Tauri's
  rusqlite; `native-rust/` reproduces the bench on rusqlite for full fidelity
  once a Rust toolchain + C compiler are installed. Neither was present in this
  session (no `cl`/`gcc`/`clang`; see PROGRESS.md), so `native-rust/` is written
  and reviewed but not yet compiled here.
- **True power loss:** `power-pull.mjs` kills the *process*, which proves WAL
  recovery is crash-consistent. Surviving a real power cut also needs the disk
  to honour FLUSH — that is the T44 hardware lab (≥50 pulls/device), exactly as
  ADR-0006 words it.
- **RAW print:** `native-rust` contains the spooler call; verifying real output
  needs a physical thermal printer (none available) → T44 hardware lab.

## The real Tauri app
The two functions in `native-rust/` map 1:1 onto Tauri commands
(`catalog_lookup`, `raw_print`). The full Tauri 2 app shell (Vite + React +
TanStack Router + WebView2 + `@tauri-apps/plugin-sql`) is built in **T21**; this
spike only needs to de-risk the native pieces, which it does.
