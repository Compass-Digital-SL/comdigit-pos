---
id: T01
title: Technology validation spike
milestone: M1
fix_version: v0.1
size: M
components: [infra, pos-desktop, pos-mobile, db]
labels: [spike, performance, offline, hardware]
depends_on: [T00]
prerequisites:
  - Rust toolchain, Android Studio + SDK/NDK and Docker installed on the dev machine
  - One Android phone (Android 9+) with USB debugging
  - At least one USB thermal printer and one Bluetooth Classic thermal printer (if not yet bought, run those checks later and mark them pending)
  - Run `lean-ctx allow playwright-cli`
jira: TBD
branch: chore/<jira>-tech-validation-spike
---
# T01 — Technology validation spike

## Goal
Prove the riskiest technology choices work together on our target hardware **before** anything is built, and lock exact versions in ADR-0001. Each choice is kept or switched to its pre-agreed fallback based on evidence.

## Read first
- docs/plan/MASTER-PLAN.md §1, §2, §7
- docs/adr/0001-technology-stack-and-version-policy.md, 0006, 0012, 0013, 0014
- docs/architecture/performance-budgets.md

## Scope
**In:** throwaway prototypes under `spikes/` (deleted or archived at the end of T02), a compatibility matrix and a scored decision for each row of ADR-0001.
**Out:** production code, CI.

## Deliverables
1. **Compatibility matrix** (`docs/plan/spikes/T01-compat-matrix.md`): Node 26 vs 24 LTS × TypeScript 7 vs 6 × Fastify 5, Zod 4, Drizzle, Better Auth, Next.js 16, Vite, Vitest 4, Biome 2, Playwright, pg-boss, Tauri 2 CLI, `@tauri-apps/*` plugins. Columns: works / issues / LTS dates / maintenance and security history / licence.
2. **Prototype A, desktop:**
   - Tauri 2 Windows app with native SQLite (WAL, `synchronous=FULL`), a JSONL journal and Drizzle `sqlite-proxy`.
   - Benchmark: insert 100k products + 300k barcodes, build an in-memory index, measure scan → lookup p95.
   - RAW print to a USB thermal printer via the Windows spooler (minimal Rust command).
3. **Prototype B, Android:** a Tauri 2 Android build of the same app, with the camera barcode-scanner plugin (decode time) and Bluetooth Classic SPP print to a portable printer (minimal Kotlin/Rust bridge).
4. **Prototype C, PWA:** SQLite-WASM with OPFS on Chrome Android and Safari iOS (persisting across reloads); `BarcodeDetector` with the ZXing-WASM fallback.
5. **Prototype D, server:**
   - Postgres 18 in Docker with two databases and two roles; prove cross-DB connection is refused.
   - RLS FORCE with `SET LOCAL` inside a transaction under a connection pool.
   - WAL-G to MinIO/R2: base backup + WAL, then PITR restore to a timestamp.
6. **OS check:** Ubuntu 24.04 vs 26.04 LTS for the server blueprint: Docker, Postgres 18 and WAL-G packages.
7. **ADR-0001 "Final pins" table** filled in with exact versions and the chosen option or fallback per row, plus amendments to other ADRs if a fallback was taken.

## Acceptance criteria
- [ ] Compatibility matrix complete; every major dependency has a decision with evidence.
- [ ] Desktop prototype: scan → lookup ≤ 50 ms p95 with 100k/300k on the reference PC (or the nearest available machine, noted); RAW print works.
- [ ] Power-pull smoke test: 5 hard power-offs during inserts leave the SQLite DB passing `quick_check`, with the journal consistent.
- [ ] Android prototype builds, scans with the camera at ≤ 300 ms, and prints to a Bluetooth Classic printer (or marked pending hardware, with a follow-up in PROGRESS.md).
- [ ] PWA prototype persists SQLite in OPFS on Android Chrome and iOS Safari.
- [ ] Cross-database access is refused; RLS isolation works under pooling.
- [ ] WAL-G PITR restore to a chosen timestamp succeeds, and the steps are documented.
- [ ] ADR-0001 final pins are filled in; any fallback is recorded as an ADR amendment.

## Tests
- Benchmarks and scripts are kept in `spikes/` with a README showing how to rerun them.

## Docs to update
- docs/adr/0001-technology-stack-and-version-policy.md (final pins)
- docs/plan/PROGRESS.md (findings, risks, any fallbacks)
