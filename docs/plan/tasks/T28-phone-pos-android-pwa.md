---
id: T28
title: Phone POS (Android app + PWA)
milestone: M4
fix_version: v0.4
size: L
components: [pos-mobile]
labels: [mobile, offline, hardware, security]
depends_on: [T22, T26]
prerequisites:
  - Google Play Console account ($25 one-time) and an Android upload/signing key stored securely (not in the repo, not in CI secrets in plain form)
  - 2 reference low-end Android phones, 1 iPhone, 2 Bluetooth portable printers (Classic SPP + BLE)
jira: TBD
branch: feature/<jira>-phone-pos
---
# T28 — Phone POS (Android app + PWA)

> **R1 SCOPE CHANGE — see [ADR-0013-A1](../../adr/0013-A1-defer-native-mobile-app.md) (Accepted, 2026-12-04).**
> For R1 there is **no native mobile app**: phone access is the **PWA in a browser**.
> The **Tauri Android app**, native camera plugin and **Bluetooth Classic SPP
> printing** are **deferred** out of R1. R1 delivers only the PWA path below
> (camera via `BarcodeDetector`/ZXing, offline SQLite-WASM/OPFS, enrolment, digital
> receipts, **HTML print preview** — device printing tested later). The Android /
> Bluetooth parts of the scope below stay for the future release that re-adds the app.

## Goal
The shop owner can bill from a phone during a power cut: a **Tauri Android app** and an **iPhone/browser PWA**. Both have a touch-first layout, continuous camera scanning, full offline selling, phone enrolment, and **Bluetooth receipt printing**.

## Read first
- docs/adr/0013-mobile-pos-and-digital-receipts.md, 0006, 0012
- MASTER-PLAN §1 (power cut), §7 (phone UX); docs/architecture/performance-budgets.md (phone)

## Scope
**In:**
- Android target of `apps/pos/src-tauri` (Tauri 2 mobile): native SQLite (WAL/FULL), journal, self-check.
- **Phone layout:** large touch targets; continuous camera scan (beep/vibrate, de-dupe 1.5 s, torch); quick product grid (favourites per terminal); swipe to remove line; bottom pay sheet; customer attach by phone number.
- Same selling rules as desktop (core engine, serials, batches, MRP, Rx, credit, loyalty, card tender with approval code).
- **Phone enrolment** as a terminal (QR from the back office), its own receipt series; remote revoke and wipe.
- **Bluetooth printing:**
  - Android Classic SPP and BLE via the `pos-printer` plugin's Android implementation (pairing from settings, reconnect, queue);
  - PWA BLE (Web Bluetooth) where supported, otherwise digital receipt only.
- OS lock check (warn when no screen lock where detectable).
- **Play Store pipeline:** signed AAB in the release workflow → internal testing track; staged rollout docs.

**Out:** digital receipts (T29), owner dashboard (T36).

## Deliverables
- Android target of `apps/pos/src-tauri` with a native SQLite store and camera scanning.
- Phone layout routes in `apps/pos/src/phone/*`.
- Android Bluetooth (Classic SPP + BLE) implementation of the `pos-printer` plugin.
- Release workflow job: signed AAB → Play internal track.

## Acceptance criteria
- [ ] Reference phone: cold start ≤ 3.5 s, camera decode ≤ 300 ms, tap → line ≤ 100 ms, RAM ≤ 250 MB with the full catalogue (100k products).
- [ ] Airplane mode: a complete sale with camera scanning and a Bluetooth print works; it syncs when back online.
- [ ] Prints on both lab Bluetooth printers (Classic + BLE) incl. Sinhala raster; reconnects after out-of-range (B1–B4).
- [ ] Battery pull mid-sale (10 runs): the sale is fully present or absent after restart.
- [ ] A revoked phone wipes its local data after pushing pending sales.
- [ ] PWA on iPhone: offline selling works from SQLite-WASM/OPFS; data persists across restarts.
- [ ] AAB is signed and uploaded to the internal track by the release workflow (dry run acceptable before T46).

## Tests
- Playwright mobile viewport E2E (PWA), Android instrumented smoke tests, a manual device checklist in the PR.

## Docs to update
- docs/manuals/customer/06-phone-pos-and-power-cuts.md (create: install, pair, sell, print, power-cut procedure)
- docs/architecture/hardware-certification.md (Bluetooth results)
- docs/architecture/security.md (phone rows)
