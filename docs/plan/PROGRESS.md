# Progress

Keep this file short: the status table, open follow-ups and open decisions. Handoff detail lives in `docs/plan/handoffs/`.

**Reading rules.** Read this file. Then read `docs/plan/handoffs/Txx.md` only for the tasks in your task's `depends_on`, plus any `in-review` task your branch is stacked on.

**Finishing a task.**
1. Set the task's status row.
2. Write `docs/plan/handoffs/Txx.md` (2 KB or less, no "built" list) with the sections: Decisions / deviations, Follow-ups, How to test, Next.
3. Add a line under "Open follow-ups" only if a later task must act on it.

Status values: `todo` · `in-progress` · `in-review` (PR open) · `done` (merged) · `blocked` (say why in the log)

## Status

| ID | Title | Status | PR |
|---|---|---|---|
| T00 | Planning bootstrap | done | initial commit |
| T01 | Technology validation spike | done | #1 |
| T02 | Monorepo scaffold and toolchain | done | #2 |
| T03 | CI pipeline, quality gates and release automation | done | #3 |
| T04 | Database foundation | done | #4 |
| T05 | API skeleton and worker | done | #5 |
| T06 | Hosting blueprint, Compass ops and agent v0 | done | #6 |
| T07 | Staff identity and email | done | #9 |
| T08 | Tenancy and organisation | done | #10 |
| T09 | RBAC, manager override and audit log | done | #11 |
| T10 | Modules, licence and settings | done | #12 |
| T11 | Design system and admin shell | done | #14 |
| T11b | Admin shell (Next.js app, PWA, CSP, Playwright/Lighthouse) | done | #15 |
| T12 | User management and platform tools | done | #20 |
| T13 | Catalog model and API | done | #21 |
| T14 | Pricing, tax, MRP, discount and loyalty-earn engine | done | #22 |
| T15 | Catalog admin UI | done | #23 |
| T16 | Import/export and data migration tooling | done | #24 |
| T17 | Inventory ledger, serials/IMEI and warranty | done | #28 |
| T18 | Batches and expiry | done | #29 |
| T19 | Transfers and stock-takes | done | #31 |
| T20 | Sync server and device enrolment | in-review | |
| T21 | Desktop POS shell (Tauri + PWA) | in-review | |
| T21b | Desktop POS native runtime (storage, durability, updater, installer) | blocked | needs T21 merged |
| T22 | Desktop selling screen | in-review | |
| T23 | Checkout, payments and sale ingestion | todo | |
| T24 | Void, reverse sale, returns and refunds | todo | |
| T25 | Shifts, cash and card reconciliation | todo | |
| T26 | Printing engine | todo | |
| T27 | Labels, device profiles and diagnostics | todo | |
| T28 | Phone POS (Android app + PWA) | todo | |
| T29 | Digital receipts (WhatsApp/SMS/link) | todo | |
| T30 | Sales back office, quotations and A4 VAT invoices | todo | |
| T31 | Customers and customer credit | todo | |
| T32 | Loyalty programme | todo | |
| T33 | Purchasing, GRN and supplier returns | todo | |
| T34 | Pharmacy compliance | todo | |
| T35 | Reporting engine and standard reports | todo | |
| T36 | Owner mobile dashboard and alerts | todo | |
| T37 | Branding and document designer | todo | |
| T38 | Business templates, provisioning and provisioning tests | todo | |
| T39 | Fleet: agent v1 and fleet console | todo | |
| T40 | Support tooling and procedures | todo | |
| T41 | Observability | todo | |
| T42 | Realistic performance and load testing | todo | |
| T43 | Security, compliance and incident response | todo | |
| T44 | Resilience and hardware certification | todo | |
| T45 | Documentation site and manuals | todo | |
| T46 | v1.0 release and pilot | todo | |

## Open decisions (management)
- **Hosting-fee lapse policy.** Proposed: reminders at 30/7/1 days → 30-day grace → back office read-only (the POS keeps selling and syncing) → after a further 90 days with notice, hand over a full data export and archive the instance.
- **Update eligibility.** Proposed: security fixes go to all instances; feature updates only to instances with active support.
- **No native mobile app in R1** (product-owner directive, 2026-12-04). Mobile = the **PWA in a browser**; the owner logs in via his phone's browser. The native **Tauri Android app** + **Bluetooth Classic SPP** printing are deferred to a future release. Mobile printing in R1 = **HTML print preview**; device printing tested later (T44). Recorded as **[ADR-0013-A1](../adr/0013-A1-defer-native-mobile-app.md)** (**Accepted**, ratified 2026-12-04); ADR-0013/0012 bodies, MASTER-PLAN §2/§7 and tasks T28/T36 updated to match.

## Open follow-ups
- T12: role/assignment admin UI + invitations; `users.manage` / `roles.manage` write routes (T09)
- T12: require-2FA-by-role at sign-in (T07, T09)
- T12: `assertCreateWithinLicence(ctx, "user")` in the user-create path (T10)
- T12: `validateTenantTin` on tenant create/edit (T08)
- T12/T38: back-office module toggles + settings UI (T10)
- Every module: `audit.record` on sensitive actions; cross-tenant 404 (IDOR) test per id route (T05, T09)
- Worker dispatcher: enumerate real tenants (T05, T08)
- `MULTI_TENANT` hostname → tenant mapping, now `x-tenant-id` (T08)
- Shared login-lockout store before a multi-process API (T07)
- T06 at enablement: live cell ACs, agent e2e CI, prod-only image prune + read-only rootfs, per-customer compose in `provision`
- T39/T41: fleet licence UI, licence re-verification, scheduled `verifyChain` + alert (T09, T10)
- T42: synthetic generator → real products/barcodes, 100k/300k set (T04)
- T11b: on-device camera decode check; `si`/`ta` admin strings; language switcher
- `apps/api` `response-validation.test.ts` flaky (>5 s cold import under turbo): set `testTimeout` (T11, T11b); same cold-import flake now also hits `@comdigit/config` `boundaries.test.ts` (T17)
- T22/T23/T20: in the sale call `allocateFefoForVariant`, record one movement per batch, pass batch MRP (`effectiveMrpMinor`) to the cart cap; server FEFO re-allocation on sync (C6) + flag; near-expiry alerts → notifications; configurable tenant tz for the expiry business date (T18)
- T23/T20: sales/sync call `inventory.recordMovements` in the sale tx and `queueSerialConflict` on serial C5; set serial sale/customer refs; oversell `warn`/`allow` from pos-core settings; wire `tenants()` for the nightly `inventory.verify` job (T17)
- T21b (native, Windows runner): wire native SQLite (WAL+`synchronous=FULL`) + PWA OPFS storage drivers; 50× crash-loop durability script; Tauri WebDriver tests; signed-updater E2E (refuses tampered); produce NSIS/MSI installer; secrets `TAURI_UPDATER_PRIVATE_KEY`/`WINDOWS_CERT_THUMBPRINT`; cold-start ≤2.5 s measured on the reference PC (T21)
- T21/T20: PIN distribution — populate the terminal `PinStore` from the `staff` pull (argon2id over staff); needs the staff payload to carry per-device hashes (T20 returns memberships only)
- T38: apply `/config` keymap overrides + feature registry into the POS registry/feature gate (T21)
- T23: feed the POS `ProductIndex` from the catalogue snapshot + incremental pulls (sync → `upsert`/`remove`) — it is empty until wired; wire the selling-screen seams (`recordOverride`, `loadBatches`, `serialStatus`, `searchCustomers`) to real services; record the reference-PC scan/search p95 (T22)
- Repo admin (manual): squash-only, delete branch on merge, Dependabot alerts, `vars.RELEASE_MANAGERS`, CODEOWNERS (T03)

## Handoffs
One file per task: `docs/plan/handoffs/Txx.md` (e.g. [T11b](handoffs/T11b.md)).
