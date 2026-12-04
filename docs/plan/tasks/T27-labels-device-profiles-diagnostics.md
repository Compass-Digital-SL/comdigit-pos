---
id: T27
title: Labels, device profiles and diagnostics
milestone: M4
fix_version: v0.4
size: M
components: [pos-desktop, admin]
labels: [hardware, compliance]
depends_on: [T26]
prerequisites:
  - Lab label printers (Xprinter XP-365B, TSC TE200) and label stock
jira: TBD
branch: feature/<jira>-labels-device-profiles
---
# T27 — Labels, device profiles and diagnostics

## Goal
Print barcode and shelf labels (incl. **MRP and expiry** for pharmacy and cosmetics). Configure each terminal's devices through **device profiles**, and give shops a **diagnostics page** to test everything.

## Read first
- docs/adr/0012
- docs/architecture/hardware-certification.md, regulatory.md (PH-3)

## Scope
**In:**
- Label templates (product name, price, barcode, MRP, expiry, batch, custom fields) → ZPL, TSPL, ESC/POS label mode, PDF sheet (A4 label sheets).
- Label print flows: from the product list, after GRN (hook for T33), from a batch, quantity per item.
- **Device profiles** (back office, per terminal): receipt printer (transport, address, paper width, raster/text, code page), drawer (pin, pulse), label printer, scanner settings (suffix, timing), customer display placeholder (R2).
- Profiles sync to the terminal via `/sync/config`.
- **Diagnostics page** on the POS: test print, raster test (Sinhala/Tamil), drawer kick, scanner test (shows decoded string + timing), label test, connection status, a log viewer (redacted).

**Out:** Bluetooth pairing on Android (T28), designer UI for templates (T37).

## Deliverables
- Label renderers (ZPL, TSPL, ESC/POS label mode, PDF sheets) and label templates in `packages/printing`.
- Device profile schema, admin screens and `/sync/config` delivery.
- POS diagnostics page.

## Acceptance criteria
- [ ] Labels print correctly on both lab label printers (ZPL and TSPL) and as an A4 PDF sheet; barcodes scan with 2 scanners.
- [ ] Pharmacy/cosmetics labels show MRP and expiry when those modules are on.
- [ ] Changing a device profile in the back office applies on the terminal at the next sync without restart.
- [ ] The diagnostics page tests every configured device and shows a clear pass/fail.
- [ ] Profile and diagnostics screens work keyboard-only on desktop and at tablet size in the back office.

## Tests
- Renderer snapshot tests (ZPL/TSPL), integration tests for profile sync, lab results in the PR.

## Docs to update
- docs/manuals/customer/07-printers-and-hardware.md (labels, device setup, diagnostics)
- docs/manuals/support/03-hardware-install.md (create)
