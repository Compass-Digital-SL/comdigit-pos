# ADR-0012: Printing and hardware abstraction
- **Status:** Accepted — amended by **[0013-A1](0013-A1-defer-native-mobile-app.md) (Accepted)**: with no native mobile app in R1, **Android Bluetooth Classic SPP** printing leaves R1 and mobile uses HTML print preview. Desktop printing is unchanged.
- **Date:** 2026-12-04

## Context
Shops use a mix of thermal printers (USB, LAN, serial, Bluetooth), RJ11 cash drawers, HID scanners and label printers. Not every shop has every device. Receipts need logos and Sinhala/Tamil text, and many cheap printers lack fonts for those scripts.

## Decision
- **`packages/printing`:** a single **document template model** (JSON blocks: logo, text, table of lines, totals, taxes, barcode/QR, separator, cut, drawer kick, conditional sections), with renderers:
  - **ESC/POS text** (fast, Latin);
  - **ESC/POS raster** (`GS v 0`) for logos and any Unicode script, Sinhala and Tamil included;
  - **HTML** for browser print and digital receipts;
  - **PDF** for A4 invoices and quotations;
  - **ZPL / TSPL / ESC-POS label** for barcode labels.
- **Transports:**
  - **Tauri Rust plugin (our own), desktop (R1):** Windows spooler RAW (`OpenPrinter`/`WritePrinter`), TCP 9100, serial/COM (covers Bluetooth printers paired on Windows). **Android Bluetooth Classic SPP is deferred** with the native Android app (0013-A1) and returns with it.
  - **PWA (R1 mobile path):** **HTML print preview** by default; WebUSB / Web Serial / Web Bluetooth (BLE) used where the browser supports them.
  - Fallback: the community `tauri-plugin-thermal-printer`, only if T01 shows our plugin is blocked.
- **Cash drawer:** an ESC/POS pulse through the printer's RJ11 port, with pin and timing configurable. Every opening is audited; no-sale openings need permission.
- **Scanners:** USB HID keyboard-wedge, detected by inter-key timing plus suffix so a scan works even when focus is elsewhere; serial scanners through Tauri; phone camera (ADR-0013).
- **Device profiles:** configured per terminal in the back office (which devices, connection, paper width, code page or raster, drawer pin). A diagnostics page offers test print, drawer kick, scanner test and Bluetooth pairing.
- **Hardware certification** (T44) publishes a **Supported Hardware List**. Only listed devices are supported in contracts.

## Consequences
- Our own Rust plugin is about 300–500 lines to maintain. It is covered by device tests in the hardware lab.
- Raster printing is slower than text. It is used only when a template needs it (logo or non-Latin text).

## Alternatives considered
- **Printer drivers + `window.print()` only:** slow, inconsistent margins, no drawer control. Rejected as the primary path; kept as the fallback.
- **QZ Tray:** a paid licence for commercial use, and an extra install. Rejected.
