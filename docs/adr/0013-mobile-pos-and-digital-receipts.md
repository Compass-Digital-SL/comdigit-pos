# ADR-0013: Phone POS (Tauri Android + PWA), camera scanning, digital receipts
- **Status:** Accepted — amended by **[0013-A1](0013-A1-defer-native-mobile-app.md) (Accepted)**: R1 drops the native Android app; mobile is the browser/PWA only. The Decision below is updated to match; the Android app returns in a future release.
- **Date:** 2026-12-04

## Context
During power cuts the shop owner must be able to bill from a phone and send the invoice by SMS or WhatsApp. Owners also watch the shop from their phones. Cheap portable Bluetooth printers mostly use **Bluetooth Classic SPP**, which web apps can't reach.

## Decision
- **Phone POS** is the same POS codebase with a **touch-first phone layout**. **R1 delivers it as a PWA only** (amendment 0013-A1):
  - **PWA** (any phone browser, iPhone and Android): SQLite-WASM/OPFS, `BarcodeDetector` with a ZXing-WASM fallback, Web Share for receipts, **HTML print preview** (BLE printing via Web Bluetooth where supported). Installable to the home screen.
  - **Tauri 2 Android app** (native SQLite, camera plugin, Bluetooth Classic + BLE printing, native SMS intent) is **deferred to a future release** — it returns if a customer needs phone thermal printing or a store presence.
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
- **R1:** one native build target (Tauri Windows desktop) plus the PWA, from one codebase. No Play Console / Android signing key needed for R1.
- **Trade-off accepted for R1 (0013-A1):** no Bluetooth Classic thermal printing on phones (HTML print preview instead), and phone storage durability leans entirely on SQLite-WASM/OPFS — so the iOS OPFS risk (ADR-0006) must be confirmed on-device.
- The deferred Android app brings back native SQLite, the camera plugin and Bluetooth Classic/BLE printing; it needs a Google Play Console account ($25 one-time) and a securely stored signing key at that point.

## Alternatives considered
- **PWA only:** no Bluetooth Classic printers, weaker storage durability. **Chosen for R1** (0013-A1) as the product owner does not need a native mobile app yet; HTML print preview covers mobile receipts for now.
- **React Native rewrite:** a second UI codebase. Rejected.
