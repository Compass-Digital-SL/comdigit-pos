<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 16. Task plan

Every task file `docs/plan/tasks/Txx-*.md` contains: goal, read-first list, scope in/out, deliverables, **acceptance criteria** (including the regulatory, security, performance, mobile and hardware ones that apply), tests, docs to update, and a branch name that carries the task id. Handoff notes go to `docs/plan/handoffs/Txx.md`.

**Definition of Done for every task:**
- `pnpm verify` green; acceptance criteria demonstrated in the PR.
- Security checklist items covered; performance budgets unaffected.
- Mobile layouts verified where the task has UI.
- Customer, Developer and Support manual sections updated.
- `PROGRESS.md` handoff note written.
- PR opened with the task id; `/code-review` run.

### Release 1: Retail Core (v1.0), T00–T46

**M1 Foundation (v0.1)**
- **T00** Planning bootstrap (this session): repo, docs, ADRs, task files. *S*
- **T01** Technology validation spike:
  - Compatibility matrix for Node 26/24 × TS 7/6 × all major dependencies.
  - Prototypes: Tauri desktop + SQLite WAL/FULL + spooler RAW print; **Tauri Android + Bluetooth Classic print + camera plugin**; SQLite-WASM/OPFS; Drizzle sqlite-proxy; WAL-G PITR restore; per-DB roles in one cluster.
  - Ubuntu 24.04 vs 26.04.
  - ADR-0001 locked. *M*
- **T02** Monorepo scaffold: pnpm/Turbo, TS config, Biome, Vitest, lefthook + commitlint, runtime pins, pnpm security settings, skeletons. *M*
- **T03** CI and quality gates: ci.yml, scanners, templates, CODEOWNERS, Renovate, release-please, task-id branch check, actor-gated release workflows. *M*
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
Execute COMDIGIT POS task T07. Read CLAUDE.md, docs/plan/PROGRESS.md, then
docs/plan/tasks/T07-*.md and the docs/plan/handoffs/Txx.md of each task in its
depends_on, and follow the task exactly. Create the branch named in the task,
implement, run pnpm verify, update the manuals, write docs/plan/handoffs/T07.md and
the PROGRESS.md status row, commit with the task id, push and open a PR. Do not
change locked decisions in docs/adr without proposing an ADR amendment first.
```

---

