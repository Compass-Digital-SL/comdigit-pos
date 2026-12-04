# ADR-0013: Phone POS (Tauri Android + PWA), camera scanning, digital receipts
- **Status:** Accepted — see **amendment [0013-A1](0013-A1-defer-native-mobile-app.md) (Proposed)**: R1 drops the native Android app; mobile is the browser/PWA only.
- **Date:** 2026-12-04

## Context
During power cuts the shop owner must be able to bill from a phone and send the invoice by SMS or WhatsApp. Owners also watch the shop from their phones. Cheap portable Bluetooth printers mostly use **Bluetooth Classic SPP**, which web apps can't reach.

## Decision
- **Phone POS** is the same POS codebase with a **touch-first phone layout**, delivered as:
  - **Tauri 2 Android app** (Play Store, internal → production tracks): native SQLite, the camera barcode plugin, Bluetooth Classic and BLE printing, share sheet and native SMS intent.
  - **PWA** (iPhone and any browser): SQLite-WASM, `BarcodeDetector` with a ZXing-WASM fallback, BLE printing where supported, Web Share.
- **A phone is an enrolled terminal** with its own receipt series. It uses the same sync, PIN, override and revoke/wipe rules (ADR-0007, ADR-0009). Phone terminals count against the licence's terminal limit.
- **Camera scanning:** continuous mode with beep and vibration, the same code de-duplicated within 1.5 s, and a torch toggle. Decode target ≤ 300 ms. It is reused for stock counts and product entry in the back office.
- **Digital receipts:**
  1. Receipt **image/PDF rendered on the device** (works offline), shared through the share sheet to WhatsApp or any app.
  2. A `wa.me/<number>?text=…` deep link with a receipt summary.
  3. **Native SMS intent** (`sms:` URI), which uses the phone's own SMS plan and needs only a signal.
  4. **Gateway SMS** sent automatically once online, using the customer's own SMS gateway credentials.
  5. A **hosted receipt link** `/r/<code>`, valid once the sale has synced.
- **WhatsApp Business Platform API** (automatic sending with no tap) is deferred to R2, because it needs Meta business verification and per-message fees.

## Consequences
- Two build targets (Windows, Android) plus the PWA from one codebase. CI builds Android only on release tags.
- A Google Play Console account ($25 one-time) and a securely stored Android signing key are required.

## Alternatives considered
- **PWA only:** no Bluetooth Classic printers, weaker storage durability. Rejected as the sole option.
- **React Native rewrite:** a second UI codebase. Rejected.
