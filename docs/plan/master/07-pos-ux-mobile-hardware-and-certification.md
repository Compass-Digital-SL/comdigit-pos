<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 7. POS UX, mobile, hardware and certification

> **R1: mobile is the PWA in a browser — no native app (ADR-0013-A1).** The
> phone/tablet UX below is delivered by the PWA; the native Tauri Android app,
> Bluetooth Classic SPP printing and the native camera plugin are deferred to a
> later release. Mobile printing in R1 is HTML print preview.

**Desktop (keyboard-first):**
- Scan/search always has focus; cart in the middle; totals on the right; on-screen shortcut hints.
- **Default keymap** (configurable; **programmable POS keyboards** are mapped through the same registry):
  - `Enter` add/confirm, `Esc` back
  - `F1` help, `F2` customer, `F3` qty, `F4` price, `F5` line discount, `F6` hold/recall, `F7` return, `F8` price check, `F9` void line, `F10` order discount, `F11` reverse sale, `F12` pay
  - `Ctrl+K` command palette, `Ctrl+L` lock
  - `3*` then scan for quantity
  - **Pay screen:** `C` cash, `K` card, `Q` QR, `B` bank, `A` account, `L` loyalty points, `X` exact amount
- **Back office:** `Ctrl+K` command palette, arrow-key list navigation, form shortcuts.

**Phone and tablet (touch-first):**
- Large buttons, **continuous camera scanning** (beep/vibrate, de-duplicates repeat scans within 1.5 s, torch), quick product grid, swipe actions.
- The share sheet sends receipts. Bluetooth printers are paired from settings.
- The camera scanner is also used for **stock counts** and **product entry** in the back office.

**Mobile responsiveness:** every screen gets phone (360 px), tablet and desktop layouts. Acceptance criteria are tested in Playwright mobile viewports and on a real low-end Android phone.

**Sale actions:**

| Action | When | Result |
|---|---|---|
| Void | Before payment completes | Cancelled; nothing recorded as sold. |
| **Reverse sale (post-void)** | A completed sale, usually the same shift or day | Needs permission and a reason. A linked reversal transaction returns stock and reverses all tenders, loyalty and credit. The original is marked *Reversed*; a reversal slip prints. |
| Return/refund | Later; can be partial | By receipt barcode, or blind with permission; restock or damaged; refund method chosen. |

**Devices:**
- **Barcode scanners:** USB HID keyboard-wedge scanners (detected by inter-key timing), serial scanners, phone camera.
- **Receipt printers:**
  - Desktop ESC/POS 58/80 mm over USB (spooler RAW), LAN (TCP 9100), serial, or Bluetooth (COM port).
  - Phone (R1): HTML print preview; BLE via Web Bluetooth where supported. Bluetooth Classic SPP returns with the native Android app (ADR-0013-A1).
  - **Raster mode** for logos and Sinhala/Tamil text.
  - Fallback: HTML print.
- **Cash drawer:** opened through the printer's RJ11 port; every opening audited.
- **Labels:** ZPL, TSPL or ESC/POS, with a PDF fallback.
- **Setup per terminal:** device profiles and a diagnostics page.

**Hardware certification (T44):** a lab protocol run on real devices; the result is a published **Supported Hardware List**.
- **Receipt printers:** text, Sinhala raster, logo, cut, drawer kick, a 100-receipt burst, paper-out, power-cycle and replug.
- **Devices to buy for the lab:**
  - Desk receipt printers: Xprinter XP-80/Q80, Epson TM-T82, Rongta RP80.
  - **Bluetooth portable printers:** Xprinter XP-P300, Rongta RPP02, generic MTP-II.
  - Label printers: Xprinter XP-365B, TSC TE200.
  - Scanners: HID 1D/2D, Honeywell.
  - Cash drawers: RJ11 24 V.
- **Reference devices:** a low-end PC (Celeron N4020/J4125, 4 GB, HDD and SSD variants); low-end Android phones (3 GB RAM, Android 9+); an iPhone.

---

