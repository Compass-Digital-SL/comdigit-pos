# spikes/ — T01 technology validation

Throwaway prototypes that de-risk ADR-0001 before anything is built. **Deleted
or archived at the end of T02** (CLAUDE.md / T01 scope). No production code here.

| Prototype | Risk it de-risks | Runnable now? |
|---|---|---|
| [`prototype-a-desktop/`](prototype-a-desktop/) | POS hot path (scan→lookup @ 100k/300k), SQLite crash durability, RAW print | **Bench + power-pull: yes** (Node 24). rusqlite + print: needs MSVC C++ build tools. |
| [`prototype-b-android/`](prototype-b-android/) | Tauri Android build, camera decode, Bluetooth Classic SPP print | No — needs an Android phone + BT printer (pending hardware). |
| [`prototype-c-pwa/`](prototype-c-pwa/) | SQLite-WASM/OPFS persistence, BarcodeDetector + ZXing fallback | Needs an HTTPS host + real iOS/Android devices. |
| [`prototype-d-server/`](prototype-d-server/) | DB-per-customer isolation, RLS under pooling, WAL-G PITR | Needs the Docker daemon running. Scripts ready. |

## Results captured in this session (dev machine, not reference hardware)
- **Prototype A bench:** in-memory scan→lookup **p95 = 0.0011 ms**, SQLite
  prepared select **p95 = 0.0437 ms** — both ≪ 50 ms budget; `quick_check` ok.
- **Prototype A power-pull:** 5 abrupt kills, `quick_check`/`integrity` ok, 0 torn
  rows — PASS (process-crash consistency; true power-loss is T44).

See each prototype's README for honest scope and what still needs hardware.
Decisions feed [`../docs/plan/spikes/T01-compat-matrix.md`](../docs/plan/spikes/T01-compat-matrix.md)
and ADR-0001 "Final pins".
