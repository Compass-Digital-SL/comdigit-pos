# COMDIGIT POS — Master Plan (revision 3)

> **Status:** Approved 2026-12-04 (revision 3). This is the locked master plan. Decisions change only through an ADR amendment in `docs/adr/`. Task-level detail lives in `docs/plan/tasks/`.

## 0. Context and decisions

Compass Digital keeps receiving POS orders (offline billing is a must; online is required) and some e-commerce/web orders. Today each one is custom development.

**Goal: one configurable platform, COMDIGIT POS, so a new customer is delivered by configuration, not development.**
- Modules are switched on per customer.
- Branding is applied through settings.
- POS terminals (desktop and phone), back office, and later e-commerce and websites share **one backend and one database per customer** (a single source of truth).

**Decisions locked through brainstorming:**

| Topic | Decision |
|---|---|
| Strategy | **Retail first, design wide, build narrow.** Foundations that are expensive to change are locked in R1. R1 must be proven by pilot shops before we expand. |
| Release 1 scope | Retail core **plus**: serial/IMEI + warranty · decimal qty, unit conversion and wholesale prices · customer credit, quotations and A4 VAT invoices · purchasing (PO/GRN) and multi-location transfers · **loyalty programme** · **phone billing (Android app / iPhone PWA), camera scanning, receipts by WhatsApp/SMS, Bluetooth printers** · **batch/expiry tracking** · **cosmetics** and **pharmacy (NMRA)** templates |
| Expansion | R2 Retail Plus → R3 Grocery & Supermarket → R4 Hospitality → R5 Commerce |
| Databases | **Every customer has their own separate database; nothing is shared between customers.** The customer chooses where it runs (§3): **Compass-hosted** (Compass servers, yearly hosting fee) or **self-owned** (their own cloud account). Same app, same updates. |
| Business model | One-time licence fee and 3 free service months. **No subscriptions.** Compass-hosted customers pay a yearly hosting fee; self-owned customers pay their cloud provider directly. |
| DR | No paid add-ons. Self-hosted Postgres with WAL-G gives point-in-time recovery almost for free (§10). |
| GitHub | Free plan, private repo, with compensating controls (§15). |
| POS clients | **Desktop:** Tauri app (Windows), keyboard-first. **Phone/tablet:** Tauri **Android** app, plus a **PWA** for iPhone/browser. All built from one codebase. |

**Changes from your original stack:**
- **Supabase is optional**, not the default. Plain Postgres in a container is cheaper per customer, and we use only standard Postgres features, so Supabase or DigitalOcean Managed Postgres stay available.
- **Vercel isn't used** (Hobby bans commercial use).
- **DigitalOcean is the recommended host, not required.** The blueprint runs on any Ubuntu LTS VPS, including Sri Lankan hosts, which helps with PDPA.

---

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

## 2. Technology decisions

T01 is a **validation spike**. It scores maturity, maintenance, security history, licence and compatibility, then locks versions in ADR-0001. Every choice has a pre-agreed fallback.

| Area | Choice | Fallback |
|---|---|---|
| Runtime | Node.js 26 LTS | Node 24 LTS (supported to Apr 2028) |
| Language | TypeScript 7 | TypeScript 6 |
| Monorepo | pnpm workspaces + Turborepo | — |
| API | Fastify 5 + Zod 4 + OpenAPI (about 1.5× Express 5 throughput) | Hono |
| Architecture | Modular monolith; worker in the same image (§4) | — |
| Database | PostgreSQL 18, one database per customer | Postgres 17 |
| ORM | Drizzle ORM (server Postgres, and the POS's SQLite via `sqlite-proxy`) | Kysely |
| Staff auth | Better Auth inside the API (argon2id, sessions, TOTP) | Custom auth on `@node-rs/argon2` |
| POS auth | Device enrolment + cashier PIN, verified offline | — |
| Jobs / realtime | pg-boss · SSE fed by LISTEN/NOTIFY | — |
| Back office | Next.js 16, React 19, Tailwind v4, shadcn/ui, TanStack Query/Table, next-intl, PWA | — |
| POS app | Vite + React 19 + TanStack Router · **Tauri 2 desktop (Windows)** · **PWA for mobile** (R1). Native **Tauri 2 Android** app deferred to a later release (ADR-0013-A1) | Electron (desktop) / Capacitor (Android) |
| POS local DB | SQLite: native in Tauri desktop (WAL/FULL); SQLite-WASM/OPFS in the PWA | IndexedDB, PWA only |
| Camera scanning | `BarcodeDetector` + ZXing-WASM (PWA) · Tauri barcode-scanner plugin returns with the Android app | — |
| Printing | Own Rust plugin (desktop): Windows spooler RAW, TCP 9100, serial/COM (includes Bluetooth COM) · PWA: **HTML print preview** (R1), Web Bluetooth (BLE)/WebUSB where supported. Android Bluetooth Classic SPP deferred (ADR-0013-A1) | Community `tauri-plugin-thermal-printer` |
| Sync | Custom outbox + delta pull (§6) | — |
| Shared logic | `packages/core`: pure TypeScript for money, tax, pricing, discounts, loyalty, numbering, barcodes | — |
| Files | S3-compatible: Cloudflare R2 (no egress fees) / MinIO / local disk | — |
| Backups | WAL-G (continuous WAL + base backups) to R2, plus nightly per-database `pg_dump` | pgBackRest |
| Runtime and ops | Docker Compose on Ubuntu LTS · Caddy · Cloudflare · **instance agent** (§3) | — |
| Quality | Biome 2, Vitest 4, Playwright (desktop and mobile viewports), fast-check, k6 | ESLint |
| Observability | Sentry (environment per instance, PII scrubbed), Uptime Kuma | — |
| Messaging | Adapters, with the customer's own credentials: SMTP/Resend/Brevo, a Sri Lankan SMS gateway. WhatsApp **share/deep link** in R1; **WhatsApp Business API** in R2 | — |

---

## 3. Hosting: every customer has their own database, in one of two places

```
COMPASS-HOSTED "CELL" (Compass server, ~25 customers)       SELF-OWNED (customer's cloud account)
┌──────────────────────────────────────────────┐            ┌───────────────────────────────┐
│ caddy (per-customer hostnames)               │            │ same stack, ONE customer:     │
│ shared admin UI container                    │            │ caddy, admin, api+worker,     │
│ per customer: api+worker container           │            │ postgres (own DB), wal-g,     │
│ postgres 18 cluster: ONE DATABASE + ROLE     │            │ instance-agent                │
│   PER CUSTOMER (no cross-DB access)          │            └───────────────────────────────┘
│ wal-g → R2 · nightly per-DB dumps            │
│ instance-agent (manages all customers here)  │
└──────────────────────────────────────────────┘
COMPASS OPS: release store (R2, signed bundles) · fleet console · demo/training/staging cell
```
- **One blueprint, two sizes.** A self-owned server is simply a cell with one customer, so there's one codebase, one agent and one update path.
- **Isolation in a Compass cell:**
  - Separate database **and** DB role per customer (`CONNECT` revoked from PUBLIC).
  - A separate API process per customer, holding only its own credentials.
  - RLS on `tenant_id` inside each database as a second layer.
  - Hostname routing in Caddy.
- **Capacity and cost:**
  - Compass cell: 8 GB / 4 vCPU VPS (~$48) runs about 25 small customers, **~$2 per customer per month**. A new cell is added when one fills up.
  - Self-owned: a 2 GB VPS (~$12) or 4 GB for multi-location (~$24), plus the R2 free tier.
- **Restoring a single customer:** from their nightly `pg_dump`, or PITR of the cell into a scratch cluster followed by an export of that one database. **Data portability:** a customer can always receive a full export of their own database.
- **Instance agent:**
  - Pulls the **signed** release manifest for each customer's channel (`stable`/`beta`/`security-only`) and verifies it.
  - Inside the customer's maintenance window: backs up that customer → loads images by digest → migrates their DB → swaps their container → health check → **automatic rollback** on failure.
  - Runs a weekly automated restore test.
  - Sends a heartbeat (versions, health, backup status, terminal-health counts; **no business data**).
  - Compass staging updates through the same agent on every merge, so the update path is tested continuously.
- **Licence and fees (fleet console):**
  - An **Ed25519-signed licence file** per customer records licensed modules, limits (locations, terminals including phones, users), the free service period end (purchase + 3 months) and the update channel. Verified offline.
  - **Selling is never blocked** by licence or fee status.
  - Hosting-fee renewals are tracked for Compass-hosted customers.
  - **Proposed policy (management to confirm):** reminders at 30/7/1 days → 30-day grace → the back office goes read-only while the POS keeps selling and syncing → after a further 90 days with notice, the customer receives a full data export and the instance is archived. Security fixes reach every instance; feature updates only reach instances with active support.

---

## 4. Architecture: microservices? No

- **A modular monolith**:
  - **Modules:** identity, tenancy, access, licensing/settings, catalog, pricing, inventory (incl. batches and serials), purchasing, sales, payments, shifts, customers/credit, loyalty, pharmacy, reporting, notifications/receipts, integrations, sync, audit, platform, files.
  - **Boundaries:** each module owns its routes, services and tables, and talks to others only through interfaces or outbox events (enforced by lint).
  - **Roles:** one image with roles (`api`, `worker`).
- **Why not microservices:** they would multiply containers and RAM on every customer's server for no benefit at this scale.
- **Single source of truth:** every client goes through the API into that customer's Postgres. No client touches the database directly.

---

## 5. Tenancy, modules, templates and zero-dev delivery

- **Hierarchy:** Tenant → Locations → Terminals (desktop **and phones**) → Shifts. Users get memberships with roles scoped to locations.
- **Multi-tenant capable code:** a database normally holds one tenant. The Compass demo database holds many, and a franchise owner could run several businesses in one.
- **Customisation ladder (never fork per customer):**
  1. Template.
  2. Module toggles, within the licence.
  3. Settings: tenant → location → terminal.
  4. Branding and document designer.
  5. Custom fields.
  6. API integration.
  7. A genuinely new need becomes a generic module in core.
  - Tenant config as YAML (export/import) makes deliveries repeatable.

**R1 modules:**
- **Core and stock:** `pos-core`, `mobile-pos`, `digital-receipts`, `multi-location`, `transfers`, `stock-take`, `variants`.
- **Industry-specific:** `units-conversion`, `price-levels`, `serials-warranty`, `batches-expiry`.
- **Sales and customers:** `quotations-invoices`, `customers`, `customer-credit`, `loyalty`.
- **Purchasing:** `purchasing`, `grn`, `supplier-returns`, `payables-basic`.
- **Pharmacy and reporting:** `pharmacy` (requires `batches-expiry`), `advanced-reports`.

**R1 templates (9):**

| Template | Presets |
|---|---|
| General retail | variants, customers, loyalty |
| Fancy/gift items | variants, loyalty, labels |
| Mobile phones & accessories | serials-warranty (IMEI), customer-credit, quotations, loyalty |
| Computers & accessories | serials-warranty, quotations-invoices, customer-credit, purchasing+grn |
| Hardware/building | units-conversion, price-levels, customer-credit, quotations-invoices, delivery notes, purchasing+grn |
| Electrical | units-conversion, serials-warranty, price-levels, customer-credit |
| Electronics | serials-warranty, variants, quotations-invoices, customer-credit |
| **Cosmetics** | variants (shade/size), batches-expiry, loyalty, gift sets (bundles) |
| **Pharmacy** | batches-expiry (FEFO), pharmacy (NMRA), purchasing+grn, supplier-returns, customers |

**Roles and permissions:**
- A granular permission catalogue: `sales.void`, `sales.reverse`, `sales.refund`, `price.override`, `cash.no_sale`, `credit.over_limit`, `loyalty.adjust`, `pharmacy.dispense_rx`, and so on.
- System roles: Owner, Admin, Manager, Cashier, Stock Keeper, Accountant, Pharmacist. Admins can create custom roles.
- **Admins invite and manage users** and set PINs.
- On the POS, a manager override (supervisor PIN, audited).
- Support impersonation needs customer consent, is time-boxed and audited.

---

## 6. Data and sync rules (full spec: `docs/architecture/sync-protocol.md`, T20)

**Core data rules:**
- Money is an integer in minor units (`bigint`); quantities are `numeric(14,3)`; no floats for money.
- IDs are UUIDv7. Timestamps are `timestamptz` UTC, shown in Asia/Colombo.
- **Append-only ledgers** for stock (per batch and serial), cash, customer credit and loyalty points.
- **One `sales` model with a `channel` field.** A reversal is a linked transaction; nothing is ever deleted.

**Protocol:**
- Pull uses `row_version` cursors scoped to the terminal; the first sync is a snapshot.
- Push sends idempotent commands, each with a UUID and a per-terminal sequence number. The server supports protocol versions N and N-1.
- Terminals keep 30 days of synced sales for DR re-push.

**Conflict resolution:**

| Situation | Rule |
|---|---|
| Same stock sold on several offline terminals | Terminals send **movements**, never levels. Oversell policy per tenant: *allow and flag* (default) or *warn*. Negative-stock report. |
| Duplicates (retry, double-click, re-push after restore) | Command UUID, `sale_id` and `(terminal, receipt_seq)` are unique; a retry returns the original result. Look-alike sales (same terminal and total, under 60 s apart) are flagged, not blocked. |
| Gaps or out-of-order commands | Processed in `terminal_seq` order; a gap holds later commands for N minutes, then they process and the gap is recorded. |
| Same serial/IMEI sold twice offline | Both sales stand; a serial conflict is queued for a manager to resolve. |
| Batch picked offline is exhausted or expired on the server | The sale stands; the server re-allocates to another batch (FEFO) and flags it. **Pharmacy: the terminal blocks known-expired batches offline.** |
| Customer created twice offline (same phone) | Phone is unique per tenant → automatic merge, sales re-pointed, logged. |
| Credit sale offline | Allowed up to last-synced available credit minus this terminal's unsynced credit; above that, a manager override. Over-limit after sync is flagged. |
| Loyalty offline | **Earning** is always allowed (ledger). **Redeeming** needs an online balance check; offline it's limited to a configurable allowance (default 0 or small), with over-redemption flagged. |
| Price changed while offline | The sale keeps the terminal's snapshot, plus an "outdated price" report. Pharmacy: **MRP cap enforced on the terminal** from the last-synced MRP. |
| Reverse sale offline | Allowed for this terminal's own sales; another terminal's sale needs online lookup or a manager override. |
| Clock skew | Business date comes from the shift; skew over 5 min is flagged. |
| Rejected command | **Quarantine**: never deleted; reviewed in the back office with fix-and-replay or void-with-reason. |

---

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

## 8. Card payments: how the POS and the bank card machine stay in step

**R1 uses "standalone" card machines**: the cashier types the amount into the bank's machine, and the two machines don't talk to each other. The POS guards against the three ways they can disagree:

1. **Approved on the bank machine, but the POS sale crashed or was cancelled.** The customer is charged and no sale exists.
   - After a crash, the POS reopens the unfinished sale on restart.
   - If a cashier cancels a sale that already has a card approval recorded, the POS forces a choice: complete the sale, or **void on the bank machine** and enter the void slip reference.
2. **Declined on the bank machine, but the cashier marks "card paid".** A sale is recorded with no money behind it.
   - Card payment requires the **approval code and last 4 digits** from the bank slip.
   - Without them, only a **manager override** (supervisor PIN, reason, audited) can complete it.
3. **Unclear result** (timeout, no slip).
   - The cashier must check the machine's last transaction before **retrying**, so the customer isn't charged twice.
   - If still unclear, the payment is marked **"uncertain"** for review.
4. **End of day:** POS card totals are matched transaction by transaction (approval codes) against the bank machine's settlement report, and differences are listed.

**True sync (ECR integration):** the POS sends the amount to the bank machine and receives the result automatically.
- R1 ships a **`PaymentTerminal` adapter interface** for this.
- The first bank integration comes in **R2**, once a pilot customer's acquiring bank provides its ECR protocol and certification. Android smart terminals (PAX/Sunmi, app-to-app) are an alternative route.
- **Online payments (R5) spec, locked now:**
  - States: `created → pending → paid|failed|expired|cancelled → refunded`, plus `uncertain`.
  - Gateway webhooks are verified and handled idempotently by gateway transaction ID; uncertain payments are polled, then go to manual review.
  - Double payments are flagged for refund; daily settlement reconciliation.

---

## 9. Security, PDPA and incident response

**Baseline:** OWASP ASVS L2 checklist (`docs/architecture/security.md`), updated by every task.

**Enforced in code:**
- **Isolation:** a separate database and role per customer, plus FORCE RLS. Generated cross-tenant and cross-database tests run in CI.
- **Authorisation and validation:** every route declares its permission and module (CI-checked); Zod validates requests **and responses**.
- **Authentication:** argon2id; TOTP required for Owner/Admin/Platform. Cookies are httpOnly, Secure and SameSite. Device tokens rotate and can be revoked (phones too). PIN hashes are salted per device, with lockout.
- **Edge and records:** rate limits, CSP, CORS allowlist, CSRF protection, Cloudflare WAF. Append-only audit log.
- **Phone POS:** OS-level device lock required (checked where possible); remote revoke wipes the phone's local data at its next contact.

**Release integrity:** signed release bundles, signed desktop installer, signed Android APK/AAB.

**Supply chain:** pnpm `minimumReleaseAge`, `onlyBuiltDependencies`, lockfile-only installs; gitleaks, osv-scanner, Semgrep CE and Trivy (CodeQL isn't available on Free); Renovate.

**PDPA** (core parts in force **1 Jan 2027**):
- The customer is the controller; Compass is a **processor** for Compass-hosted customers.
- **T43 compliance pack:** processor agreement, privacy notice, DPIA, DPO guidance, breach procedure, records of processing.
- In the product: data subject tools (export, rectify, delete or anonymise), consent flags, retention settings.
- **Hosting location:** a Sri Lankan host, or Singapore/India with **legal review** (an R1 go-live gate).

**Incident response** (T43, practised as a tabletop exercise):
- Severity levels, roles, contact tree, evidence preservation and break-glass access.
- **Runbooks:**
  - **Compromised account:** revoke sessions and device tokens, reset credentials, review the audit log, notify the customer.
  - **Leaked API key or secret:** rotate and revoke, search logs for use, notify.
  - **Lost or stolen phone or PC:** revoke the device and remote-wipe its local data at next contact; recover unsynced sales where possible.
  - **Ransomware on a POS PC:** isolate, revoke, reinstall, re-enrol, recover from the journal.
  - **Ransomware on a cell or server:** rebuild from the blueprint, PITR-restore every affected database to before the infection, rotate all secrets.
  - **Suspected exposure of one customer's data:** contain, scope it from audit and access logs, notify the customer (controller), support their PDPA notification, post-mortem.
  - **Supply-chain compromise:** channel freeze, yank, re-release.

---

## 10. Backups and DR

- **Self-hosted Postgres (cells and self-owned):**
  - WAL-G continuous WAL archive to R2 (`archive_timeout` 60 s) with nightly base backups.
  - **Plus a nightly per-customer `pg_dump`** for single-customer restores and portability.
  - Encrypted.
  - **Retention:** 7-day PITR window, 30 daily and 12 monthly backups.
  - Weekly automated restore test by the agent; a quarterly manual drill.
- **Targets:**
  - **RPO ≤ 5 min** for back-office data.
  - **POS sales RPO ≈ 0**: terminals re-push 30 days of sales after a restore, idempotently.
  - **RTO ≤ 4 h** for a whole cell or self-owned server; **≤ 1 h** for a single customer restored from their dump.
- **Managed-DB option (Supabase/DO):** provider daily backups plus nightly dumps to R2. Back-office RPO is 24 h; POS sales still ≈ 0.
- **Terminals:** local DB, journal, and a pre-update local backup.
- **Compass ops:** R2 versioning plus nightly dumps of the fleet console.

---

## 11. Regulatory acceptance criteria

**VAT (T14, T30):**
- VAT-registered flag and **9-digit TIN**; configurable rates (18% preset, confirmed at go-live).
- **A4 tax invoice** in the revised IRD format (Gazette 2481/22, **mandatory since 1 Oct 2026**):
  - "TAX INVOICE" title.
  - Supplier and purchaser TINs.
  - Invoice date, supply date, serial number, description, quantity, value excluding VAT, VAT amount, total including VAT, payment mode.
  - **VAT-taxable items only**; exempt items go on a separate invoice.
- Invoice data stored structured, **ready for the IRD RAMIS e-invoicing API** (integration in R2).
- **Sign-off:** an accountant reviews sample invoices.

**Pharmacy (R1: T13, T14, T18, T34):**
- **NMRA maximum retail price** enforced, including offline (2025 pricing regulations).
- MRP shown on labels and receipts where required.
- Expired batches blocked; FEFO selection; near-expiry alerts.
- **Prescription-only items** need a prescription record at sale (prescriber, patient, reference) and the `pharmacy.dispense_rx` permission.
- **Controlled-drug register:** per-transaction record and register report.
- Batch recall traceability.
- **Gate:** a pharmacist or regulatory adviser signs off before a pharmacy customer goes live.

**Cosmetics:** batch/expiry tracking and alerts; labelling fields (ingredients note, origin) as custom fields.

**Records:** never deleted; retained at least as long as the statutory period (confirmed with the accountant).

**PDPA:** §9.

---

## 12. Performance budgets and realistic testing

| Area | Budget |
|---|---|
| Desktop POS (reference PC) | Cold start ≤ 2.5 s; scan → line + total ≤ 50 ms p95 with **100k SKUs / 300k barcodes**; search ≤ 30 ms; pay → print ≤ 300 ms; RAM ≤ 300 MB |
| Phone POS (3 GB Android) | Cold start ≤ 3.5 s; camera decode ≤ 300 ms; tap → line ≤ 100 ms; full catalogue loaded; ≤ 250 MB RAM |
| Admin | Mobile LCP ≤ 2.0 s; INP ≤ 200 ms; ≤ 200 KB gzipped JS per route |
| API (2 GB self-owned / 8 GB cell with 25 customers) | Reads ≤ 150 ms p95; writes ≤ 300 ms p95 |
| Sync and DB | Pull of 10k rows ≤ 3 s; hot queries ≤ 50 ms p95 |

**Realistic test suite (T42):**
- **Generator:** 100k products, 300k barcodes, 20 locations, 200 terminals (including phones), 5 years of history (~10M sale lines), 50k customers with credit and loyalty ledgers, 20k serials, 30k batches.
- **Scenarios:**
  - 200 terminals reconnecting at once, each holding **7 days of offline sales**.
  - 50 terminals selling continuously for 8 h.
  - A **full cell of 25 customers** under concurrent load.
  - Reports over 10M lines.
  - Low-end PC and phone with the full catalogue.
- A reduced suite runs nightly in CI; the full suite runs before each release.

---

## 13. Support and operations (T40, T45)

- **Onboarding playbook:**
  1. Requirements checklist.
  2. Hosting choice (Compass-hosted or self-owned).
  3. Provision.
  4. Template and configuration.
  5. Data migration.
  6. Hardware install against the Supported Hardware List.
  7. Phone POS install and pairing.
  8. Training.
  9. Go-live.
  10. Two weeks of hypercare.
- **Data migration:** import wizard (products, barcodes, customers with credit and loyalty opening balances, suppliers, serials, batches with expiry, opening stock); dry run; validation report; **stock cut-over procedure**.
- **Troubleshooting guides:** printer, Bluetooth pairing, scanner, camera, drawer, sync stuck, terminal offline, clock skew, update failed.
- **Remote support:** in-app diagnostics bundle (PII-redacted, uploaded with consent); RustDesk (self-hosted) or AnyDesk with consent; break-glass server access.
- **Update recovery:**
  - Desktop POS: pre-update local backup, channels, pin or roll back, **safe mode**.
  - Android: staged Play rollout with halt.
  - Server: automatic agent rollback.
- **Ticketing:** Jira Service Management Free (3 agents), with SLAs per support plan.

---

## 14. Jira

- **Project:** key **CDPOS**, Scrum, 2-week sprints.
- **Epics:**
  - R1 milestones: M1 Foundation · M2 Platform Core · M3 Catalog & Stock · M4 POS (desktop and phone) · M5 Back Office, Customers & Purchasing · M6 Delivery Engine & Fleet · M7 Hardening & Pilot.
  - Later releases: R2 Retail Plus · R3 Grocery & Supermarket · R4 Hospitality · R5 Commerce.
- **Fix Versions:** v0.1–v0.7 (R1 milestones) → **v1.0** (R1 GA) · v1.1 R2 · v1.2 R3 · v1.3 R4 · v1.4 R5.
- **Components:** api, admin, pos-desktop, pos-mobile, agent, core, db, infra, docs. **Labels:** security, performance, offline, hardware, compliance, mobile, `module-<id>`.
- **Workflow:** To Do → In Progress → In Review → QA → Done. Points: S=3, M=5, L=8.
- **Links:** GitHub for Jira links branches (`feature/CDPOS-12-slug`), commits and PRs.
- **How T00 creates it:** through the Atlassian connector, after you authorise `/mcp` and create the empty CDPOS project. Fallback: `docs/plan/jira/jira-import.csv`.

---

## 15. CI/CD and releases (GitHub Free, private)

- **Branching:** trunk-based: `feature/CDPOS-n-slug` → PR → squash-merge to `main`.
- **`ci.yml`:** Turbo-affected lint, typecheck, unit and integration tests (Postgres 18 service container), builds, scanners, Playwright smoke (desktop and mobile viewports). Path filters keep usage within 2,000 free minutes. Windows and Android builds run on release tags only.
- **Compensating controls** (protections aren't enforced on Free): lefthook pre-push `pnpm verify`; CODEOWNERS; PR checklist; no direct pushes by team rule; release workflows check the actor against `RELEASE_MANAGERS` and that the tag is on `main`; secrets prefixed `STAGING_*`/`PROD_*`.
- **Staging:** every merge to `main` builds bundles → `staging` channel → the Compass staging cell's agent updates itself.
- **Release:**
  1. release-please opens a Release PR (changelog and platform semver).
  2. Merging tags `vX.Y.Z` and builds signed server bundles, the **signed Windows installer** and the **signed Android AAB** (Play internal testing track).
  3. Promote to **beta** (canary customers), then **stable**. Agents update in their maintenance windows; the Android Play rollout is staged. A **channel freeze** switch halts a bad release.
- **Migrations:** expand/contract only, compatible with N-1 POS clients and the previous API, so rollback is always safe.

---

## 16. Task plan

Every task file `docs/plan/tasks/Txx-*.md` contains: goal, read-first list, scope in/out, deliverables, **acceptance criteria** (including the regulatory, security, performance, mobile and hardware ones that apply), tests, docs to update, Jira key, branch name and handoff notes.

**Definition of Done for every task:**
- `pnpm verify` green; acceptance criteria demonstrated in the PR.
- Security checklist items covered; performance budgets unaffected.
- Mobile layouts verified where the task has UI.
- Customer, Developer and Support manual sections updated.
- `PROGRESS.md` handoff note written.
- PR opened with the Jira key; `/code-review` run.

### Release 1: Retail Core (v1.0), T00–T46

**M1 Foundation (v0.1)**
- **T00** Planning bootstrap (this session): repo, docs, ADRs, task files, Jira. *S*
- **T01** Technology validation spike:
  - Compatibility matrix for Node 26/24 × TS 7/6 × all major dependencies.
  - Prototypes: Tauri desktop + SQLite WAL/FULL + spooler RAW print; **Tauri Android + Bluetooth Classic print + camera plugin**; SQLite-WASM/OPFS; Drizzle sqlite-proxy; WAL-G PITR restore; per-DB roles in one cluster.
  - Ubuntu 24.04 vs 26.04.
  - ADR-0001 locked. *M*
- **T02** Monorepo scaffold: pnpm/Turbo, TS config, Biome, Vitest, lefthook + commitlint, runtime pins, pnpm security settings, skeletons. *M*
- **T03** CI and quality gates: ci.yml, scanners, templates, CODEOWNERS, Renovate, release-please, Jira-key branch check, actor-gated release workflows. *M*
- **T04** Database foundation: Drizzle, expand/contract migrations, RLS framework, **per-customer DB and role provisioning**, seeds, synthetic data generator, generated cross-tenant and cross-database isolation tests. *M*
- **T05** API skeleton: module pattern, config, pino with redaction, RFC 9457 errors, security middleware, OpenAPI, idempotency, tenant transaction plugin, worker, route registry (CI-checked), non-root images. *M*
- **T06** **Hosting blueprint and Compass ops:**
  - cloud-init and hardening; Compose stack (cell with 1..N customers: caddy, shared admin, api+worker per customer, postgres, WAL-G).
  - R2 storage; release store and bundle signing.
  - **Agent v0** (pull, verify, migrate, swap, health, rollback).
  - Compass staging/demo cell with CD through the agent; backup and restore runbook.
  - **Needs your accounts.** *L*

**M2 Platform Core (v0.2)**
- **T07** Staff identity: Better Auth (password, verify/reset, TOTP), email adapter with the customer's own credentials. *M*
- **T08** Tenancy and organisation: tenants, locations, terminals (desktop/phone), memberships, platform role, isolation tests. *M*
- **T09** RBAC: permission catalogue, roles and custom roles, location scoping, manager override tokens, audit log. *L*
- **T10** Modules, licence and settings: module registry and dependencies, signed licence file, hierarchical settings, `/me/capabilities`. *M*
- **T11** Design system and admin shell: packages/ui (responsive phone/tablet/desktop), **keyboard shortcuts and `Ctrl+K`**, **camera-scan component**, auth screens, PWA, i18n, SDK, CSP. *L*
- **T12** User management and platform tools: invite users, roles, locations, PINs, deactivate, reset 2FA; consented support impersonation. *M*

**M3 Catalog & Stock (v0.3)**
- **T13** Catalog model and API: categories, brands, units and conversions (decimal qty), products, variants (incl. shade/size), barcodes, internal barcode generation, serial/warranty terms, **pharmacy attributes** (generic name, strength, form, Rx-only, controlled schedule, NMRA registration, MRP), custom fields, images, search. *L*
- **T14** Pricing, tax, discount and loyalty-earn engine in `packages/core`: price levels, location prices, unit pricing, **VAT/TIN**, **MRP cap**, discount limits, rounding, loyalty earn calculation; property tests. *L*
- **T15** Catalog admin UI (responsive; camera barcode capture on phones). *L*
- **T16** Import/export and migration tooling (all R1 entities, incl. batches/expiry and loyalty balances); dry run; cut-over procedure. *M*
- **T17** Inventory ledger: movements, levels, weighted-average cost, oversell policy, adjustments, **serial/IMEI lifecycle and warranty**, reorder points. *L*
- **T18** **Batches and expiry:** batch-level stock, FEFO allocation, expired-batch block (offline too), near-expiry alerts, batch recall trace. *M*
- **T19** Transfers and stock-takes: send → in transit → receive; counts with scanner **or phone camera**; variance approval; inventory UI. *M*

**M4 POS: desktop and phone (v0.4)**
- **T20** Sync server: enrolment and pairing (PC and phone), device tokens and remote revoke/wipe, pull/push, snapshot, **conflict rules (§6) with a test matrix**, quarantine, versioning, terminal health. *L*
- **T21** POS shell (desktop): Tauri (SQLite WAL/FULL, journal, startup self-check, pre-update backup, safe mode), PWA build, sync client, PIN login and lock, keymap registry with F1 overlay and programmable-keyboard mapping, update channels. *L*
- **T22** Selling screen (desktop, keyboard-first): HID scan, in-memory index, cart (decimal qty, price levels, serial capture, **batch selection FEFO**, **Rx capture**), overrides, holds, customer and loyalty attach, credit check. *L*
- **T23** Checkout and payments: multi-tender (incl. **loyalty points**), **standalone card flows (§8)**, crash-after-payment recovery, `PaymentTerminal` adapter interface, numbering, outbox, server ingest (recompute with core, ledgers, idempotent). *L*
- **T24** Void, **reverse sale (post-void)**, returns, exchanges and refunds (incl. serials, batches, loyalty and credit reversal). *M*
- **T25** Shifts and cash: float, paid in/out, no-sale, X/Z reports, blind close, **card batch reconciliation**, variance alerts. *M*
- **T26** Printing engine: template model, ESC/POS text and raster, HTML/PDF, Tauri Rust plugin (spooler RAW, TCP 9100, serial/Bluetooth COM), drawer kick, WebUSB fallback. *L*
- **T27** Labels, device profiles and diagnostics (labels include MRP/expiry for pharmacy and cosmetics). *M*
- **T28** **Phone POS:** Tauri Android app and PWA (iPhone), touch layout, continuous camera scanning, quick grid, phone enrolment, **Bluetooth printing** (Android Classic SPP, BLE), Play Store pipeline (internal track). *L*
- **T29** **Digital receipts:** receipt image/PDF rendered on device; WhatsApp share and `wa.me` link; **native SMS intent (works offline)**; gateway SMS auto-send; hosted receipt link `/r/<code>`; receipt preferences per customer. *M*

**M5 Back Office, Customers & Purchasing (v0.5)**
- **T30** Sales back office: sales list and detail, reprint/resend, quotations → sale, **A4 VAT tax invoice**, delivery notes, reversals view, quarantine review. *L*
- **T31** Customers and credit: phone-first profiles, quick add on POS and phone, credit limits, on-account sales, debtor payments, statements, aging, PDPA tools. *L*
- **T32** **Loyalty programme:** earn rules (amount, category multipliers), tiers, expiry, redemption as tender, offline rules (§6), loyalty card (phone number or printed barcode), SMS notifications, adjustments with permission. *M*
- **T33** Purchasing: suppliers, POs, **GRN with serial and batch/expiry capture**, cost updates, labels after GRN, supplier returns (incl. expired stock), basic payables. *L*
- **T34** **Pharmacy compliance:** Rx records at dispense, controlled-drug register and report, MRP enforcement checks and price-violation report, recall report, pharmacist role, sign-off checklist. *M*
- **T35** Reporting: sales, VAT, margin, stock valuation, low stock, **expiry and near-expiry**, serial/warranty, debtor aging, **loyalty liability**, outdated-price sales, negative stock, loss prevention (voids, reversals, refunds, no-sale), pharmacy registers; CSV/XLSX/PDF exports. *L*
- **T36** Owner mobile dashboard: live sales over SSE by location and terminal (incl. phones), open shifts, drawer cash, alerts with web push. *M*

**M6 Delivery Engine & Fleet (v0.6)**
- **T37** Branding and document designer: receipts, A4 invoices, quotations, labels, digital receipts, emails/SMS templates; live preview; numbering; location overrides. *L*
- **T38** **9 templates** and provisioning wizard, tenant config YAML, **automated provisioning tests** (CI provisions every template from scratch and runs journeys with configuration only; isolation suite on top; lint bans tenant-specific branches). *L*
- **T39** Fleet: agent v1 (multi-customer cells, channels, maintenance windows, per-customer backup and rollback, restore tests, heartbeat) + **fleet console** (cells, customers, versions, health, backups, **licences, service periods, hosting renewals**, reminders) + desktop and Android update channels. *L*
- **T40** Support tooling and procedures: diagnostics bundle, remote support, update recovery and safe mode, onboarding and migration playbooks, troubleshooting guides, Jira Service Management. *M*

**M7 Hardening & Pilot (v0.7 → v1.0)**
- **T41** Observability: Sentry across api/admin/desktop/android/agent (PII scrubbed), uptime, logs, terminal fleet health, alerting. *M*
- **T42** Realistic performance and load tests (§12), incl. a full 25-customer cell and phone budgets. *L*
- **T43** Security and compliance: threat model, ASVS L2, claude-security scan and fixes, incident runbooks and a tabletop exercise, PDPA pack, legal review of hosting (gate). *L*
- **T44** Resilience and hardware certification: chaos tests (network, ≥ 50 power pulls, phone battery death, clock skew, duplicates and re-push, 7-day offline, version skew), **hardware lab incl. Bluetooth printers and reference phones**, Supported Hardware List, full Playwright E2E (desktop and mobile). *L*
- **T45** Documentation site (Astro Starlight):
  - **Customer User Manual:** setup, desktop POS keyboard cheat-sheet, **phone POS and power-cut procedure**, every R1 module, hardware guides, troubleshooting, FAQ.
  - **Developer & Delivery Manual:** architecture, local setup, adding a module, provisioning (cell and self-owned), releases, fleet operations.
  - **Support Manual.**
  - Screenshots via Playwright; PDFs. *L*
- **T46** v1.0 release and pilot: code signing (Windows and Android), beta → stable, go-live checklist, **2 pilot shops (one retail; one pharmacy or cosmetics)**, 4-week hypercare, exit report. *M*

**R1 exit criteria:**
- Pilots live for 4 weeks; reconciliation shows **zero unexplained missing or duplicate sales**.
- At least one real power-cut day handled with phone billing.
- T44 suite green on certified hardware.
- A new shop provisioned in **under 1 day with zero code changes**, on both hosting options.
- Restore drill within RTO.
- Accountant sign-off on invoices; pharmacist sign-off for pharmacy.
- PDPA pack and hosting legal review complete.

### Later releases (epics and task lists in the ROADMAP now; detailed task files written in each release's planning task)
- **R2 Retail Plus (v1.1):** promotions and coupons · gift cards and store credit · **Store Hub (LAN sync)** · **integrated card payments (bank ECR / Android terminals)** · **WhatsApp Business API** auto-receipts · **IRD RAMIS e-invoicing** · repairs and service jobs · catalog/stock API and webhooks for existing websites · customer-facing display · Sinhala/Tamil translations.
- **R3 Grocery & Supermarket (v1.2):** weighed items and scale barcodes · scale integration · high-volume lanes · grocery template · scale certification.
- **R4 Hospitality (v1.3):** menus, modifiers, recipes, tables and stations, service charge · restaurant POS (kitchen tickets per station over LAN, split/merge; phones as waiter devices) · KDS · restaurant/café templates.
- **R5 Commerce (v1.4):** commerce backend · PayHere, COD and bank slip with full reconciliation (§8) · storefront · fulfilment and click-and-collect · headless kit for existing `compass-*` sites.

**Per-task prompt.** After `/clear`, paste this with only the number changed:
```
Execute COMDIGIT POS task T07. Read CLAUDE.md, docs/plan/PROGRESS.md (handoff notes),
then docs/plan/tasks/T07-*.md and follow it exactly. Create the branch named in the
task, implement, run pnpm verify, update the manuals and PROGRESS.md, commit with the
Jira key, push and open a PR. Do not change locked decisions in docs/adr without
proposing an ADR amendment first.
```

---

## 17. This session after approval (T00)
1. **Create the private repo** `Compass-Digital-SL/comdigit-pos` (squash-merge only, delete merged branches, Dependabot alerts on). Initialise `G:\Projects\COMDIGIT POS` and push `main`.
2. **Write the planning set:**
   - `CLAUDE.md`.
   - `docs/plan/MASTER-PLAN.md` (this plan), `ROADMAP.md`, `PROGRESS.md`, `TASK-PROMPT.md`.
   - **47 task files T00–T46**.
   - ADRs, one per locked decision (incl. hosting profiles, sync conflict rules, card and online payment flows, licence policy).
   - Architecture docs: overview, hosting and cells, data model, sync and conflicts, security/ASVS, incident response, DR, performance, hardware certification, modules and templates, keymap, regulatory.
   - Manual skeletons (customer, developer & delivery, support).
   - `.gitignore`, a proprietary `LICENSE`, and `README`.
3. **Jira:** if the connector is authorised and the CDPOS project exists, create 11 epics, fix versions, components and 47 R1 stories with acceptance criteria, then write the keys back into the task files. Otherwise produce `jira-import.csv` with import steps.
4. **Commit and push.**

## 18. Your prerequisites
- **T00:** authorise Atlassian via `/mcp` and create the empty CDPOS project (or use the CSV). Install GitHub for Jira.
- **T01/T06:**
  - Cloudflare (R2 and DNS), DigitalOcean (Compass staging/demo cell), Sentry, a product domain.
  - Run `lean-ctx allow playwright-cli` (it's blocked by the lean-ctx shell allowlist; the lean-ctx MCP also failed to connect this session).
- **T28:** a Google Play Console account ($25 one-time) and an Android signing key kept in a safe place.
- **T26/T27/T28/T44:** the hardware lab in §7 (incl. 2 Bluetooth printers), a reference low-end PC, 2 low-end Android phones, an iPhone, and a UPS.
- **T30:** an accountant. **T34:** a pharmacist or regulatory adviser. **T43:** a lawyer (PDPA, hosting location).
- **T46:** a Windows code-signing certificate and 2 pilot shops.
- **Management decisions:** the hosting-fee lapse policy and whether feature updates need active support (§3 proposals).

## 19. Verification
- **T00:**
  - The private repo exists with all docs on `main`.
  - Each task file has acceptance criteria and a Jira key (or CSV row).
  - Jira shows the epics, fix versions and stories.
- **Every task:** `pnpm verify` green locally and in CI; acceptance criteria listed in the PR; mobile layouts checked; manuals and PROGRESS updated.
- **Each milestone:** the staging cell updated through the agent, Playwright smoke (desktop and mobile), a claude-security scan, and the applicable performance and resilience checks.
- **v1.0:** the R1 exit criteria, documented in the T46 report.
