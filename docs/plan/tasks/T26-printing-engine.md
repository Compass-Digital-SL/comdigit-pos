---
id: T26
title: Printing engine
milestone: M4
fix_version: v0.4
size: L
components: [pos-desktop, core]
labels: [hardware, performance]
depends_on: [T21]
prerequisites:
  - Lab printers from docs/architecture/hardware-certification.md (desk receipt printers at minimum) and an RJ11 cash drawer
jira: TBD
branch: feature/<jira>-printing-engine
---
# T26 — Printing engine

## Goal
`packages/printing` plus our own Tauri Rust plugin print receipts fast and reliably on cheap thermal printers: ESC/POS text and **raster (logos, Sinhala/Tamil)**, HTML and PDF output, drawer kick, and spooler RAW, TCP 9100 and serial/Bluetooth COM transports, with WebUSB/HTML fallback in the PWA.

## Read first
- docs/adr/0012-printing-and-hardware-abstraction.md
- docs/architecture/hardware-certification.md (P1–P11), performance-budgets.md (pay → print)

## Scope
**In:**
- Template model (JSON blocks: logo, text with styles, line table, totals, tax summary, barcode/QR, separator, cut, drawer kick, conditional sections, i18n strings).
- Renderers:
  - ESC/POS text (code pages);
  - **ESC/POS raster** (render text with a bundled Sinhala/Tamil font to a 1-bit bitmap; dithering for logos);
  - HTML;
  - PDF (A4 and 80 mm).
- Default receipt template (sale, reversal slip, return slip, X/Z).
- **Tauri Rust plugin `pos-printer`:** list printers; Windows spooler RAW (`OpenPrinter`/`WritePrinter`); TCP 9100; serial/COM (covers Bluetooth COM); status/error mapping; timeouts; retries; a job queue that survives a printer power-cycle.
- **Drawer kick** (pin 2/5, pulse timing configurable).
- PWA: WebUSB/Web Serial where available, otherwise HTML print.
- Reprint (`Ctrl+P`), and "committed but not printed" detection hook for self-check.

**Out:** labels and device profiles UI (T27), Android Bluetooth (T28), branding designer (T37).

## Deliverables
- `packages/printing`: template model, ESC/POS text and raster, HTML and PDF renderers, default receipt templates.
- `apps/pos/src-tauri/plugins/pos-printer` (Rust): spooler RAW, TCP 9100, serial/COM, job queue, drawer kick.
- PWA WebUSB/Web Serial transport and HTML print fallback.
- Lab test results recorded in hardware-certification.md.

## Acceptance criteria
- [ ] Pay → print start ≤ 300 ms on the reference PC (USB and LAN).
- [ ] Sinhala and Tamil text print legibly in raster mode on at least 2 lab printers (photos in PR).
- [ ] 100-receipt burst prints all receipts in order (P7).
- [ ] Printer power-cycle mid-shift: the next job succeeds without restarting the POS (P9).
- [ ] Drawer opens 20/20 via RJ11 on the lab drawer (P6).
- [ ] Paper-out shows a clear error, and reprint works after the roll change (P8).
- [ ] The Rust plugin has unit tests and passes `cargo clippy -D warnings` and `cargo audit`.

## Tests
- Renderer snapshot tests (byte streams, PNG of raster), Rust unit tests, lab checklist results in the PR.

## Docs to update
- docs/manuals/customer/07-printers-and-hardware.md (create: connecting printers, drawer, test print)
- docs/manuals/developer/08-printing-and-hardware.md (create)
- docs/architecture/hardware-certification.md (results so far)
