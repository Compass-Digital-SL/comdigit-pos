# ADR-0013-A1: Defer the native mobile app for R1 — mobile is the browser/PWA
- **Status:** Accepted (product-owner directive 2026-12-04; ratified, bodies propagated)
- **Date:** 2026-12-04
- **Amends:** ADR-0013 (Phone POS), and the printing knock-on in ADR-0012.

## Context
ADR-0013 shipped **two** phone delivery targets: a native **Tauri 2 Android app**
(Play Store) and a **PWA** (any browser). The product owner has decided that for
R1 there is **no need for a native mobile app**: the owner — and any mobile user —
**logs into the system through the phone's browser**. "At least for now."

The owner also accepts **print preview** (on-screen / HTML) for mobile for now,
with real device printing to be tested later.

## Decision (R1)
1. **Drop the native Tauri Android app from R1.** Mobile = the **PWA in a browser**
   (installable to the home screen, but not a store app).
2. The **owner dashboard** (T36) is a **responsive web** view — no native app.
3. **Desktop POS is unchanged** — Tauri 2 on Windows stays the primary selling app.
4. The PWA keeps the ADR-0013 browser capabilities: `BarcodeDetector` + ZXing-WASM
   fallback for camera scanning, SQLite-WASM/OPFS storage, Web Share for receipts.
5. **Printing on mobile (R1): HTML print preview is acceptable.** Device printing
   from a phone (Web Bluetooth/BLE where supported) is validated later (T44); it is
   not an R1 gate.

## Knock-on effects
- **Out of R1 (deferred, revisit in a later release):**
  - Tauri 2 Android build + signing, Play Console.
  - `@tauri-apps/plugin-barcode-scanner` (native Android camera) — PWA camera instead.
  - **Bluetooth Classic SPP** printing (ADR-0012) — this was the *only* reason the
    Android native app was required for printing; with no native app it leaves R1.
    Portable-printer support on mobile, if needed later, is BLE via Web Bluetooth
    or returns with the native app.
- **Still in R1:** desktop ESC/POS printing (USB spooler RAW, TCP 9100, serial) is
  unchanged (ADR-0012); HTML/PDF renderers cover on-screen preview and A4 invoices.
- **Spike (T01):** Prototype **B (Android)** is **descoped for R1**; Prototype
  **C (PWA)** is the mobile path and remains the thing to validate on real devices.
- **Tasks:** T28 (Phone POS) becomes "Phone POS (PWA)"; T36 (Owner dashboard) is
  web-only. The native Android app and Bluetooth Classic SPP move to a future
  release's backlog.

## Why this is safe
- MASTER-PLAN §1 still holds: phone billing during a power cut works, because the
  **PWA runs offline** (SQLite-WASM/OPFS, ADR-0006) in the browser. What changes is
  only the *packaging* (browser, not a store app) and that **Bluetooth Classic
  thermal printing** is not available on mobile in R1 (HTML preview instead).
- No desktop capability is lost.

## Risks to note
- iOS Safari OPFS durability under storage pressure is still the open PWA risk
  (ADR-0006 fallback = IndexedDB); now more important since the PWA is the *only*
  mobile path. Confirm on-device (Prototype C checklist).
- If a pilot customer needs phone thermal printing in R1, that reopens the native
  Android app decision — raise a new amendment then.

## Status note
Ratified 2026-12-04. Updated to match: ADR-0013 and ADR-0012 bodies, ADR-0001
(POS row) and ADR-0006 (journal note), MASTER-PLAN §0/§2/§7, and tasks T28/T36.
This file remains the record of *why* R1 is PWA-only.

### Downstream docs still mentioning the Android app (reconciled when their task runs)
The native Android app is *deferred, not deleted*, so these keep their Android
content; each is corrected to "deferred / future release" when its task is worked:
- `docs/architecture/overview.md` (system diagram), `docs/architecture/hardware-certification.md` (BT printer protocol) — T44.
- `docs/plan/ROADMAP.md` + MASTER-PLAN §16 task list (T28 one-liner) — cosmetic, next planning pass.
- ADR-0015 (Android builds on release tags), ADR-0016 (Android app signing), T03/T06/T46 (Play Console, signing key) — the build/release tasks, when the app returns.
