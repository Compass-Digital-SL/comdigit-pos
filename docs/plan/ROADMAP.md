# COMDIGIT POS — Roadmap

Strategy: **retail first, design wide, build narrow.** Release 1 locks every foundation that is expensive to change: per-customer databases, tenancy and RLS, money and ID types, ledgers, one `sales` model with a `channel` field, the sync protocol (Store Hub-ready), module registry, permissions, print templates and the update agent. Later releases plug in as modules without schema rewrites.

## Releases

| Release | Version | Theme | Detail level now |
|---|---|---|---|
| **R1 Retail Core** | v0.1–v0.7 milestones → **v1.0** | Retail POS proven in pilot shops | Full task files T00–T46 |
| R2 Retail Plus | v1.1 | Promotions, gift cards, Store Hub, integrated card terminals, WhatsApp API, IRD e-invoicing, repairs, website API | Task list below; files written in R2-00 |
| R3 Grocery & Supermarket | v1.2 | Weighed items, scales, high-volume lanes | Task list below |
| R4 Hospitality | v1.3 | Restaurant/café: menus, tables, kitchen tickets, KDS | Task list below |
| R5 Commerce | v1.4 | E-commerce backend, payment gateways, storefront, website kit | Task list below |

## Release 1 milestones (Jira Fix Versions)

| Milestone | Fix version | Tasks | Outcome |
|---|---|---|---|
| M1 Foundation | v0.1 | T00–T06 | Validated stack, monorepo, CI, DB and API skeletons, hosting blueprint, agent v0, staging cell |
| M2 Platform Core | v0.2 | T07–T12 | Auth, tenancy, RBAC, modules and licence, admin shell, user management |
| M3 Catalog & Stock | v0.3 | T13–T19 | Catalog, pricing/tax/MRP engine, import, inventory ledger, serials, batches/expiry, transfers |
| M4 POS (desktop + phone) | v0.4 | T20–T29 | Offline sync, desktop and phone POS, checkout, returns/reversals, shifts, printing, labels, digital receipts |
| M5 Back Office, Customers & Purchasing | v0.5 | T30–T36 | Invoices/quotations, customers and credit, loyalty, purchasing/GRN, pharmacy compliance, reports, owner dashboard |
| M6 Delivery Engine & Fleet | v0.6 | T37–T40 | Branding/designer, 9 templates and provisioning tests, fleet agent and console, support tooling |
| M7 Hardening & Pilot | v0.7 → v1.0 | T41–T46 | Observability, load tests, security and compliance, resilience and hardware certification, manuals, pilot release |

## Release 1 task list

Size: S = 3 points, M = 5, L = 8. Total: **305 points** (1 S, 22 M, 24 L).

| ID | Title | Size | Depends on |
|---|---|---|---|
| T00 | Planning bootstrap | S | — |
| T01 | Technology validation spike | M | T00 |
| T02 | Monorepo scaffold and toolchain | M | T01 |
| T03 | CI pipeline, quality gates and release automation | M | T02 |
| T04 | Database foundation | M | T02 |
| T05 | API skeleton and worker | M | T04 |
| T06 | Hosting blueprint, Compass ops and agent v0 | L | T03, T05 |
| T07 | Staff identity and email | M | T05 |
| T08 | Tenancy and organisation | M | T04, T07 |
| T09 | RBAC, manager override and audit log | L | T08 |
| T10 | Modules, licence and settings | M | T09 |
| T11 | Design system and admin shell | L | T07, T10 |
| T12 | User management and platform tools | M | T09, T11 |
| T13 | Catalog model and API | L | T08, T10 |
| T14 | Pricing, tax, MRP, discount and loyalty-earn engine | L | T13 |
| T15 | Catalog admin UI | L | T11, T13, T14 |
| T16 | Import/export and data migration tooling | M | T11, T13 |
| T17 | Inventory ledger, serials/IMEI and warranty | L | T13 |
| T18 | Batches and expiry | M | T17 |
| T19 | Transfers and stock-takes | M | T11, T17 |
| T20 | Sync server and device enrolment | L | T08, T14, T17 |
| T21 | Desktop POS shell (Tauri + PWA) | L | T11, T20 |
| T22 | Desktop selling screen | L | T14, T18, T21 |
| T23 | Checkout, payments and sale ingestion | L | T22 |
| T24 | Void, reverse sale, returns and refunds | M | T23 |
| T25 | Shifts, cash and card reconciliation | M | T23 |
| T26 | Printing engine | L | T21 |
| T27 | Labels, device profiles and diagnostics | M | T26 |
| T28 | Phone POS (Android app + PWA) | L | T22, T26 |
| T29 | Digital receipts (WhatsApp/SMS/link) | M | T23, T26 |
| T30 | Sales back office, quotations and A4 VAT invoices | L | T11, T23 |
| T31 | Customers and customer credit | L | T11, T23 |
| T32 | Loyalty programme | M | T14, T31 |
| T33 | Purchasing, GRN and supplier returns | L | T11, T17, T18 |
| T34 | Pharmacy compliance | M | T18, T22 |
| T35 | Reporting engine and standard reports | L | T30, T33 |
| T36 | Owner mobile dashboard and alerts | M | T11, T23 |
| T37 | Branding and document designer | L | T26, T30 |
| T38 | Business templates, provisioning and provisioning tests | L | T34, T37 |
| T39 | Fleet: agent v1 and fleet console | L | T06, T10 |
| T40 | Support tooling and procedures | M | T39 |
| T41 | Observability | M | T39 |
| T42 | Realistic performance and load testing | L | T38 |
| T43 | Security, compliance and incident response | L | T38 |
| T44 | Resilience and hardware certification | L | T28, T29, T39 |
| T45 | Documentation site and manuals | L | T38 |
| T46 | v1.0 release and pilot | M | T41–T45 |

**Work that can run in parallel** (separate developers or sessions, after the dependencies merge):
- T03 ∥ T04
- T17–T19 ∥ T15–T16
- T26–T27 ∥ T22–T25
- T30–T36 split across two developers
- T39–T41 ∥ T37–T38

**Estimate:** about 300 points. That's roughly 8 two-week sprints for one developer working with Claude, or 5–6 sprints for two developers, plus 4 weeks of pilot hypercare. Recalibrate after Sprint 1 using actual velocity.

### Release 1 exit criteria
- Two pilot shops (one retail; one pharmacy or cosmetics) live for 4 weeks. Daily reconciliation shows **zero unexplained missing or duplicate sales**.
- At least one real power-cut day handled with phone billing.
- The T44 resilience suite is green on certified hardware.
- A new shop is provisioned in **under 1 day with zero code changes**, on both hosting options.
- A restore drill completes within RTO.
- An accountant signs off the tax invoices; a pharmacist signs off pharmacy.
- The PDPA pack and the hosting-location legal review are complete.

## Later releases (detailed task files written in each release's `-00` planning task)

**R2 Retail Plus (v1.1)**
- R2-00 Release planning and task files
- R2-01 Promotions and coupons (BOGO, bundles, time-based, category %)
- R2-02 Gift cards and store credit
- R2-03 Store Hub: LAN sync relay on a designated terminal
- R2-04 Store Hub failover, conflict tests, certification
- R2-05 Integrated card payments: first bank ECR protocol
- R2-06 Android smart-terminal (PAX/Sunmi) app-to-app payments
- R2-07 WhatsApp Business API automatic receipts and notifications
- R2-08 IRD RAMIS e-invoicing integration
- R2-09 Repairs and service jobs (mobile/computer shops)
- R2-10 Public catalog/stock API, API keys and webhooks for existing websites
- R2-11 Customer-facing display
- R2-12 Sinhala and Tamil translations
- R2-13 Release v1.1

**R3 Grocery & Supermarket (v1.2)**
- R3-00 Planning
- R3-01 Weighed items and price/weight-embedded scale barcodes
- R3-02 Scale integration (serial and label-printing scales)
- R3-03 High-volume lanes and express mode
- R3-04 Grocery/supermarket template and scale certification
- R3-05 Release v1.2

**R4 Hospitality (v1.3)**
- R4-00 Planning
- R4-01 Menus, modifiers, recipes (BOM)
- R4-02 Tables, floor plans, stations, service charge
- R4-03 Restaurant POS: tables, kitchen tickets per station over LAN, split/merge
- R4-04 Waiter phones
- R4-05 Kitchen display (KDS)
- R4-06 Restaurant/café templates and certification
- R4-07 Release v1.3

**R5 Commerce (v1.4)**
- R5-00 Planning
- R5-01 Commerce backend: carts, checkout, online orders in `sales`, reservations, OTP shopper accounts
- R5-02 PayHere, COD, bank slip with full reconciliation
- R5-03 Multi-tenant storefront
- R5-04 Fulfilment and click-and-collect
- R5-05 Headless kit (SDK + Web Components) for existing `compass-*` websites
- R5-06 Release v1.4
