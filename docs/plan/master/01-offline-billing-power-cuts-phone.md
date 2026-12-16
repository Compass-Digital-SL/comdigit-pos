<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 1. Offline billing, power cuts and phone billing

**Always-offline-capable:**
- Every terminal (PC or phone) bills from its own local SQLite copy and never waits for the internet. Sync runs in the background.
- Each terminal has its own receipt series (`LOC-T2-000123`) and unique transaction IDs, so terminals never clash.

**Power cut at the shop:**
1. **Desk setup:** a UPS for the PC, printer and router (we give customers the advice).
2. **Phone billing:**
   - The owner or cashier switches to the **phone POS**, which is an enrolled terminal with its own receipt series. It holds the same products, prices and customers locally and bills fully offline.
   - **Printing:** desktop prints to thermal printers (USB/LAN/serial/Bluetooth-COM). On phones in **R1 the PWA shows an HTML print preview** (BLE where the browser supports it); battery-powered Bluetooth Classic thermal printing returns with the native Android app (deferred, ADR-0013-A1).
   - **Digital receipt instead of printing:**
     - WhatsApp share of a receipt image/PDF generated on the phone (works offline-first).
     - **SMS through the phone's own SMS app** (needs only a signal, no data).
     - A gateway SMS or hosted receipt link once online.
3. **Back online:** everything syncs and the stock ledger reconciles.

**Durability (honest wording):**
- **When a sale counts as done:** only after it is committed to SQLite (WAL, `synchronous=FULL`). That survives power loss **when the disk honours flushes**.
- **Second copy:** the desktop app also appends every sale to a journal file.
- **Never promised:** we don't claim "can never lose a sale". Instead we provide detection and recovery.

**Recovery procedures** (runbook; tested in T44):
- **Startup self-check:** SQLite `quick_check`; journal ↔ DB cross-check (sales only in the journal are re-imported); receipt-gap detection; "committed but not printed" reprint prompt.
- **Corrupted local DB:** rebuild from the server snapshot plus the journal; support export/upload tool.
- **Gaps, quarantined commands and unsynced age** are shown to managers and in the fleet console.

**Hardware testing (T44):**
- ≥ 50 power pulls mid-sale on reference low-end PCs (HDD, cheap SSD, NVMe), with and without a UPS.
- Battery-drain and power-off tests on reference Android phones.

**Minimum hardware:**
- PC: Windows 10/11, 64-bit. Tauri needs WebView2, so **Windows 7 isn't supported**.
- Phone: Android 9+ with 3 GB RAM, or a recent iPhone.

**Known limit:** while the internet is down, terminals in the same shop don't see each other's live data. Fixing that needs the **Store Hub (LAN sync)** in R2. The protocol is designed for it now.

---

