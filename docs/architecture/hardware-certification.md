# Hardware certification

Contracts cover only devices on the **Supported Hardware List (SHL)**, published in the customer manual (T45). T26–T28 build the drivers; T44 runs the full certification. See ADR-0012.

## Lab inventory (to purchase before T26)
| Category | Devices |
|---|---|
| Desk receipt printers (80 mm) | Xprinter XP-80/Q80, Epson TM-T82, Rongta RP80 |
| Bluetooth portable printers (58 mm) | Xprinter XP-P300, Rongta RPP02, generic MTP-II |
| Label printers | Xprinter XP-365B, TSC TE200 |
| Barcode scanners | Generic USB HID 1D, generic USB HID 2D, Honeywell (Voyager/Hyperion class) |
| Cash drawers | RJ11 24 V standard drawer (×2) |
| Reference PCs | Celeron N4020/J4125 4 GB with HDD; same with cheap SSD; a mid NVMe machine |
| Reference phones | 2 × low-end Android (3 GB, Android 9+ and a recent version), 1 × iPhone |
| Power | 1 × line-interactive UPS (650–850 VA); switched power strip for power-pull tests |

## Certification protocol (per device)
### Receipt printers
| # | Test | Pass criteria |
|---|---|---|
| P1 | Text receipt (Latin) 58/80 mm | Correct layout, no truncation |
| P2 | **Sinhala and Tamil raster** receipt | Legible, correct glyph shaping |
| P3 | Logo (raster) | Correct size, no banding |
| P4 | Barcode + QR on receipt | Scannable by 2 scanners and a phone |
| P5 | Paper cut (full/partial) | Cuts every time |
| P6 | **Drawer kick** via RJ11 | Opens 20/20 |
| P7 | **100-receipt burst** | All printed, in order, no lost jobs |
| P8 | Paper-out mid-job | POS shows an error; reprint works after the roll change |
| P9 | Printer power-cycle mid-shift | Next job succeeds without restarting the POS |
| P10 | Cable replug (USB) / network drop (LAN) | Reconnects automatically or with one "retry" |
| P11 | Pay → print start | ≤ 300 ms (performance budget) |

### Bluetooth printers (Android app + PWA where applicable)
P1–P5, P7 (50 receipts), plus:
| # | Test | Pass |
|---|---|---|
| B1 | Pair from the POS settings screen | Works in ≤ 3 steps |
| B2 | Out-of-range and back | Reconnects; queued receipt prints |
| B3 | Printer battery low/off | Clear error; offer WhatsApp/SMS receipt instead |
| B4 | Phone sleep/wake between sales | Prints without re-pairing |

### Label printers
ZPL/TSPL label with barcode, price, MRP, expiry; 50-label batch; calibration; gap sensor.

### Scanners
| # | Test | Pass |
|---|---|---|
| S1 | EAN-13, EAN-8, UPC-A, Code128, QR (2D only) | All decode |
| S2 | HID detection while focus is elsewhere | Scan still reaches the sale |
| S3 | Fast repeated scans (10 in 5 s) | All lines registered, no merged digits |
| S4 | Prefix/suffix configuration | Documented setup barcode |

### Phone cameras
Decode ≤ 300 ms on the reference phones for EAN-13 and Code128 in shop lighting, plus the torch on a dim shelf; continuous mode de-duplicates repeats within 1.5 s.

## Resilience tests (T44, reference devices)
- **≥ 50 power pulls mid-sale** on each reference PC (HDD, SSD, NVMe), with and without the UPS. After each: the sale is either fully present or absent; the journal cross-check is consistent; no corrupt DB that the self-check can't handle.
- **Phone battery death** mid-sale (10 runs per phone): the same criteria.
- Results go into the T44 report and the SHL notes (e.g. "HDD machines: UPS strongly recommended").

## Supported Hardware List format
| Device | Connection | Status | Notes |
|---|---|---|---|
| Xprinter XP-80 | USB / LAN | Certified vX.Y | Raster recommended for Sinhala |

Status values: **Certified** (passed everything), **Compatible** (passed with documented limits), **Not supported**.
