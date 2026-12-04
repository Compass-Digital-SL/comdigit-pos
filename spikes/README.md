# spikes/ — T01 technology validation

Throwaway prototypes that de-risk ADR-0001 before anything is built. **Deleted
or archived at the end of T02** (CLAUDE.md / T01 scope). No production code here.

| Prototype | Risk it de-risks | Runnable now? |
|---|---|---|
| [`prototype-a-desktop/`](prototype-a-desktop/) | POS hot path (scan→lookup @ 100k/300k), SQLite crash durability, RAW print | **EXECUTED** — bench + power-pull on Node 24 & 26, rusqlite bench. Print needs a physical printer. |
| [`prototype-b-android/`](prototype-b-android/) | Tauri Android build, camera decode, Bluetooth Classic SPP print | **Descoped for R1** (ADR-0013-A1): no native mobile app — kept for a future release. |
| [`prototype-c-pwa/`](prototype-c-pwa/) | SQLite-WASM/OPFS persistence, BarcodeDetector + ZXing fallback | **The R1 mobile path.** Pending on-device test (HTTPS host + real iOS/Android). |
| [`prototype-d-server/`](prototype-d-server/) | DB-per-customer isolation, RLS under pooling, WAL-G PITR | **EXECUTED** — all PASS on `postgres:18` (Docker). |

## Results captured in this session (dev machine, not reference hardware)
- **Prototype A** (native SQLite WAL+FULL, 100k/300k): in-memory scan→lookup
  **p95 ≈ 0.001 ms** (Node 24, Node 26 **and** rusqlite), prepared SELECT
  p95 ≤ 0.05 ms, `quick_check` ok. Power-pull: 0 torn rows, PASS.
- **Prototype D** (`postgres:18`): cross-DB refusal, RLS-under-pooling, and
  WAL-G base-backup + PITR-to-timestamp — all PASS. See its `results-2026-12-04.md`.
- **Toolchains installed:** Rust 1.100.1 + MSVC C++ Build Tools (native crate
  compiles); Node 26.14.0 validated.

See each prototype's README for honest scope and what still needs hardware.
Decisions feed [`../docs/plan/spikes/T01-compat-matrix.md`](../docs/plan/spikes/T01-compat-matrix.md)
and ADR-0001 "Final pins".
