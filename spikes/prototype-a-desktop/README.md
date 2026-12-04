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
| `native-rust/` | The same bench on **rusqlite** + the `raw_print` Windows-spooler function. | Rust 1.100.1 + MSVC C++ tools (installed). **Compiles + bench runs.** |

## Results captured (this session)
Machine: dev PC (x64), **not** the reference Celeron N4020. Re-measure on
reference hardware in T44. Result files in `bench/results/` and `native-rust/`.

```
# node:sqlite, Node 24 and Node 26 (100k products / 300k barcodes / 100k scans)
  Node 24.15.0: in-memory p95 0.0011ms · prepared SELECT p95 0.0437ms · quick_check ok
  Node 26.14.0: in-memory p95 0.0010ms · prepared SELECT p95 0.0507ms · quick_check ok
  power-pull  : 5 abrupt kills, quick_check/integrity ok, 0 torn rows -> PASS

# rusqlite (native, the engine Tauri uses) — cargo run --release -- bench
  insert 1002ms · index 126ms · in-memory lookup p95 0.0005ms · quick_check ok -> PASS
```

The in-memory margin is ~4 orders of magnitude, so a 10–50× slower reference
CPU still clears 50 ms comfortably.

## Honest scope / what is NOT proven here
- **Engine fidelity:** validated on both `node:sqlite` **and** rusqlite (the real
  Tauri engine) — the rusqlite crate now compiles with MSVC and its bench PASSes.
- **True power loss:** `power-pull.mjs` kills the *process*, which proves WAL
  recovery is crash-consistent. Surviving a real power cut also needs the disk
  to honour FLUSH — that is the T44 hardware lab (≥50 pulls/device), exactly as
  ADR-0006 words it.
- **RAW print:** `native-rust` contains the spooler call and compiles; verifying
  real output needs a physical thermal printer (none available) → T44 lab.

## The real Tauri app
The two functions in `native-rust/` map 1:1 onto Tauri commands
(`catalog_lookup`, `raw_print`). The full Tauri 2 app shell (Vite + React +
TanStack Router + WebView2 + `@tauri-apps/plugin-sql`) is built in **T21**; this
spike only needs to de-risk the native pieces, which it does.
