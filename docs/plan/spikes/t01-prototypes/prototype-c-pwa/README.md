# Prototype C — PWA (SQLite-WASM/OPFS + BarcodeDetector)

Validates the PWA storage + scanning path for ADR-0006 and ADR-0013:
- SQLite-WASM persists in **OPFS** across reloads (iPhone Safari + Android Chrome);
- `BarcodeDetector` works, with a **ZXing-WASM** fallback where it is missing
  (notably iOS Safari, which has no BarcodeDetector).

## How to run
OPFS and the camera both require a **secure context** and the SQLite-WASM
`opfs-sahpool` VFS needs cross-origin isolation headers:

```
COOP:  same-origin
COEP:  require-corp
```

Serve `opfs-sqlite.html` over HTTPS with those headers (e.g. a tiny Caddy or a
Vite dev server with the headers set), open it on each device, and:
1. Press **Insert 1000 rows** → **reload the page** → press **Count**.
   A non-zero count after reload proves OPFS persistence.
2. Press **Start camera scan**, point at a barcode, read the decode time
   (target ≤ 300 ms).

## Device checklist (fill in during the hardware lab)
| Device | OPFS persists | Scanner path | Decode time |
|---|---|---|---|
| Android Chrome (reference phone) | pending | BarcodeDetector | pending |
| iOS Safari (iPhone) | pending | ZXing-WASM fallback | pending |

## Status in this environment
Not executed here: there is no Android/iOS device and no HTTPS+COOP/COEP host in
the sandbox. The page is self-contained and ready for the hardware lab. The
pinned library versions are real (checked against npm): `@sqlite.org/sqlite-wasm`
3.54.1-build1, `zxing-wasm` 3.1.8.

> Known risk to confirm on-device: iOS Safari has historically evicted OPFS
> under storage pressure. The on-device test must include a storage-pressure
> pass; IndexedDB (Dexie) stays the documented fallback (ADR-0006).
