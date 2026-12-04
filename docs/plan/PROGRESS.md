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
| T01 | Technology validation spike | in-review | TBD | PR pending |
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

### T01 — Technology validation spike — 2026-12-04
- **Built:** `spikes/` with four prototypes (A desktop, B Android, C PWA, D server),
  the compatibility matrix (`docs/plan/spikes/T01-compat-matrix.md`), the pinned
  list (`docs/architecture/dependency-matrix.md`), ADR-0001 "Final pins" filled,
  and amendments 0001-A1 (Node, **Proposed**) and 0001-A2 (Vitest 5, Accepted).
- **Decisions / pins** (versions checked against npm 2026-12-04): TS 7.0.2,
  Fastify 5, Zod 4, Drizzle 0.45 (pin exact, pre-1.0), Better Auth 1, Next 16,
  React 19, **Vite 8**, Tauri 2, Biome 2, **Vitest 5**, Playwright 1, fast-check 4,
  **Postgres 18**, **Ubuntu 24.04 LTS**.
- **Real results captured (dev PC, x64 — NOT the reference Celeron):**
  - Prototype A benchmark (100k products / 300k barcodes / 100k scans, native
    SQLite WAL+synchronous=FULL via Node 24 `node:sqlite`): in-memory scan→lookup
    **p95 0.0011 ms**, prepared SELECT **p95 0.0437 ms** — both ≪ 50 ms budget;
    `quick_check` ok. Result file: `spikes/prototype-a-desktop/bench/results/`.
  - Prototype A power-pull: 5 abrupt process kills mid-insert → `quick_check` +
    `integrity_check` ok, 0 torn rows, committed rows monotonic — PASS.
- **Deviations / why (honest):**
  1. **Runtime.** Node 26 was **not installed** on the dev machine (only Node
     24.15). Node 26 was therefore never exercised, so the ADR-0001 fallback
     trigger ("26 fails") was not evaluated. Pinning Node 24 is written as a
     **Proposed** amendment (0001-A1) for the team to confirm, not silently locked.
  2. **Benchmark engine.** Prototype A ran under Node's `node:sqlite` (same SQLite
     amalgamation Tauri's rusqlite wraps), because the Rust native path could not
     be compiled here. `spikes/.../native-rust/` reproduces it on rusqlite + holds
     the Windows-spooler `raw_print` — written and reviewed, not yet compiled.
  3. **Rust/Tauri toolchain.** Installed rustup + Rust 1.100.1 + cargo (winget).
     `cargo build` fails: **no MSVC C++ Build Tools** present (full VS 2022 is
     installed but without the C++ workload), and MSYS2's `/usr/bin/link` shadows
     the MSVC linker. A VS BuildTools VCTools install was launched but needs
     elevation/large download. To finish on this machine, run **elevated**:
     `winget install Microsoft.VisualStudio.2022.BuildTools --override "--quiet --wait --add Microsoft.VisualStudio.Workload.VCTools --includeRecommended"`,
     then from Git Bash `export PATH="$PATH:/c/Users/User/.cargo/bin"` and
     `cargo build --release` in `spikes/prototype-a-desktop/native-rust`.
  4. **Prototype D (Postgres)** not executed: the Docker daemon was down and could
     not be started from the sandbox (lean-ctx allowlist blocks the launcher).
     Scripts are complete; `cd spikes/prototype-d-server && docker compose up -d && bash run.sh && bash walg-pitr.sh`.
  5. **Prototypes B (Android) and C (PWA on-device)** are **pending hardware** (no
     Android phone, no iOS device, no USB/Bluetooth thermal printer). READMEs hold
     the exact build/run steps and device checklists.
- **Open risks to close with hardware (T44 lab + this spike's leftovers):**
  - True power-loss durability (≥50 pulls/device) — the process-kill test only
    proves WAL crash-consistency, not disk-flush honesty (ADR-0006 wording).
  - iOS Safari OPFS persistence under storage pressure (fallback stays IndexedDB).
  - RAW spooler print + Bluetooth Classic SPP print on real printers.
  - Scan→lookup re-measured on the reference Celeron N4020 (margin is ~10^4, so
    expected to pass, but must be confirmed).
- **Follow-ups (not in T01 scope):** provision Node 26 in CI to settle 0001-A1
  before T02 locks the toolchain; pin a WAL-G release tag in T06; add libsodium
  encryption to the WAL-G config in the T06 blueprint.
- **How to test what's here:** `cd spikes/prototype-a-desktop/bench && node bench-sqlite.mjs && node power-pull.mjs` (Node 24+; both print a PASS verdict).
- **Next (T02):** monorepo scaffold + toolchain. Delete/archive `spikes/` at the
  end of T02 per scope. Carry the pins from `docs/architecture/dependency-matrix.md`.

### T00 — Planning bootstrap — 2026-12-04
- **Built:**
  - Private repo `Compass-Digital-SL/comdigit-pos` (squash-merge only, delete merged branches, Dependabot alerts on).
  - Planning set: master plan, roadmap, 47 task files, ADRs 0001–0018, architecture docs, manual skeletons, CLAUDE.md.
  - Jira CSV generator and `jira-import.csv` (11 epics, 47 stories, 305 points). The generator also validates every task file: `node scripts/plan/generate-jira-csv.mjs --check`.
  - `scripts/plan/write-back-jira-keys.mjs`, which writes Jira keys from a Jira CSV export into the task files.
- **Jira:** the Atlassian connector wasn't authorised this session, so no issues were created through the API. Import `docs/plan/jira/jira-import.csv` (steps in `docs/plan/jira/README.md`), or authorise the connector and ask Claude to create the issues. Afterwards, write each issue key into the `jira:` field of the matching task file and into the table above.
- **Repo settings that need GitHub Team:** branch protection, rulesets and environment approvals aren't available on the Free plan. The compensating controls are listed in ADR-0015.
- **Next:** T01, the technology validation spike. Prerequisites: run `lean-ctx allow playwright-cli`; have Docker running; set up an Android SDK/NDK for the Tauri Android prototype, plus a Bluetooth thermal printer if one is available.
