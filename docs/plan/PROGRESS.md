# Progress and handoff log

Every task session updates this file before opening its PR:
1. Set the task's status in the table.
2. Add a handoff entry at the top of the log.

The next session reads this first.

Status values: `todo` · `in-progress` · `in-review` (PR open) · `done` (merged) · `blocked` (say why in the log)

## Status

| ID | Title | Status | Jira | PR |
|---|---|---|---|---|
| T00 | Planning bootstrap | done | TBD | initial commit |
| T01 | Technology validation spike | todo | TBD | |
| T02 | Monorepo scaffold and toolchain | todo | TBD | |
| T03 | CI pipeline, quality gates and release automation | todo | TBD | |
| T04 | Database foundation | todo | TBD | |
| T05 | API skeleton and worker | todo | TBD | |
| T06 | Hosting blueprint, Compass ops and agent v0 | todo | TBD | |
| T07 | Staff identity and email | todo | TBD | |
| T08 | Tenancy and organisation | todo | TBD | |
| T09 | RBAC, manager override and audit log | todo | TBD | |
| T10 | Modules, licence and settings | todo | TBD | |
| T11 | Design system and admin shell | todo | TBD | |
| T12 | User management and platform tools | todo | TBD | |
| T13 | Catalog model and API | todo | TBD | |
| T14 | Pricing, tax, MRP, discount and loyalty-earn engine | todo | TBD | |
| T15 | Catalog admin UI | todo | TBD | |
| T16 | Import/export and data migration tooling | todo | TBD | |
| T17 | Inventory ledger, serials/IMEI and warranty | todo | TBD | |
| T18 | Batches and expiry | todo | TBD | |
| T19 | Transfers and stock-takes | todo | TBD | |
| T20 | Sync server and device enrolment | todo | TBD | |
| T21 | Desktop POS shell (Tauri + PWA) | todo | TBD | |
| T22 | Desktop selling screen | todo | TBD | |
| T23 | Checkout, payments and sale ingestion | todo | TBD | |
| T24 | Void, reverse sale, returns and refunds | todo | TBD | |
| T25 | Shifts, cash and card reconciliation | todo | TBD | |
| T26 | Printing engine | todo | TBD | |
| T27 | Labels, device profiles and diagnostics | todo | TBD | |
| T28 | Phone POS (Android app + PWA) | todo | TBD | |
| T29 | Digital receipts (WhatsApp/SMS/link) | todo | TBD | |
| T30 | Sales back office, quotations and A4 VAT invoices | todo | TBD | |
| T31 | Customers and customer credit | todo | TBD | |
| T32 | Loyalty programme | todo | TBD | |
| T33 | Purchasing, GRN and supplier returns | todo | TBD | |
| T34 | Pharmacy compliance | todo | TBD | |
| T35 | Reporting engine and standard reports | todo | TBD | |
| T36 | Owner mobile dashboard and alerts | todo | TBD | |
| T37 | Branding and document designer | todo | TBD | |
| T38 | Business templates, provisioning and provisioning tests | todo | TBD | |
| T39 | Fleet: agent v1 and fleet console | todo | TBD | |
| T40 | Support tooling and procedures | todo | TBD | |
| T41 | Observability | todo | TBD | |
| T42 | Realistic performance and load testing | todo | TBD | |
| T43 | Security, compliance and incident response | todo | TBD | |
| T44 | Resilience and hardware certification | todo | TBD | |
| T45 | Documentation site and manuals | todo | TBD | |
| T46 | v1.0 release and pilot | todo | TBD | |

## Open decisions (management)
- **Hosting-fee lapse policy.** Proposed: reminders at 30/7/1 days → 30-day grace → back office read-only (the POS keeps selling and syncing) → after a further 90 days with notice, hand over a full data export and archive the instance.
- **Update eligibility.** Proposed: security fixes go to all instances; feature updates only to instances with active support.

## Handoff log (newest first)

### T00 — Planning bootstrap — 2026-12-04
- **Built:**
  - Private repo `Compass-Digital-SL/comdigit-pos` (squash-merge only, delete merged branches, Dependabot alerts on).
  - Planning set: master plan, roadmap, 47 task files, ADRs 0001–0018, architecture docs, manual skeletons, CLAUDE.md.
  - Jira CSV generator and `jira-import.csv` (11 epics, 47 stories, 305 points). The generator also validates every task file: `node scripts/plan/generate-jira-csv.mjs --check`.
  - `scripts/plan/write-back-jira-keys.mjs`, which writes Jira keys from a Jira CSV export into the task files.
- **Jira:** the Atlassian connector wasn't authorised this session, so no issues were created through the API. Import `docs/plan/jira/jira-import.csv` (steps in `docs/plan/jira/README.md`), or authorise the connector and ask Claude to create the issues. Afterwards, write each issue key into the `jira:` field of the matching task file and into the table above.
- **Repo settings that need GitHub Team:** branch protection, rulesets and environment approvals aren't available on the Free plan. The compensating controls are listed in ADR-0015.
- **Next:** T01, the technology validation spike. Prerequisites: run `lean-ctx allow playwright-cli`; have Docker running; set up an Android SDK/NDK for the Tauri Android prototype, plus a Bluetooth thermal printer if one is available.
