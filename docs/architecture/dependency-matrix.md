# Dependency matrix (pinned majors)

The authoritative list of pinned **major** versions for the platform. The
scoring and evidence behind each decision live in
[`docs/plan/spikes/T01-compat-matrix.md`](../plan/spikes/T01-compat-matrix.md).
Exact versions are pinned in each package's `package.json` from T02; Renovate
keeps minor/patch flowing under `minimumReleaseAge`.

Last reviewed: **2026-12-04** (T01).

| Area | Package | Pinned major | Licence | Notes |
|---|---|---|---|---|
| Runtime | node | **26 LTS** | MIT | v26.14.0 validated on Prototype A (ADR-0001-A1, Accepted); fallback 24 LTS → Apr 2028 |
| Language | typescript | **7** | Apache-2.0 | `strict` |
| Monorepo | turbo | 2 | MIT | |
| API | fastify | 5 | MIT | |
| Validation | zod | 4 | MIT | type provider + OpenAPI |
| ORM | drizzle-orm / drizzle-kit | 0.45 / 0.31 | Apache-2.0 / MIT | pre-1.0 → pin exact, gate upgrades |
| Database | postgres | **18** | PostgreSQL | validated by Prototype D (isolation+RLS+PITR); fallback 17 |
| Auth | better-auth | 1 | MIT | argon2id/sessions/TOTP |
| Auth (hash) | @node-rs/argon2 | 2 | MIT | PIN + fallback auth |
| Email (SMTP) | nodemailer | **10** | MIT | SMTP adapter (Mailpit dev); Resend/Brevo use `fetch` (T07). v10 — v7 had HIGH advisories (CVE-2026-82659 file read/SSRF) |
| Jobs | pg-boss | 12 | MIT | |
| Admin | next | 16 | MIT | React 19 |
| Admin i18n | next-intl | 4 | MIT | |
| UI runtime | react / react-dom | 19 | MIT | |
| POS bundler | vite | **8** | MIT | |
| POS router | @tanstack/react-router | 1 | MIT | |
| POS native | @tauri-apps/cli, /api | 2 | Apache-2.0 OR MIT | Rust 1.100.1 + MSVC C++ tools installed; native crate compiles |
| POS SQLite | @tauri-apps/plugin-sql | 2 | MIT OR Apache-2.0 | |
| POS scan | @tauri-apps/plugin-barcode-scanner | 2 | MIT OR Apache-2.0 | Android |
| PWA SQLite | @sqlite.org/sqlite-wasm | 3 | Apache-2.0 | OPFS |
| PWA scan | zxing-wasm | 3 | MIT | iOS Safari fallback |
| Lint/format | @biomejs/biome | 2 | MIT OR Apache-2.0 | |
| Unit tests | vitest | **5** | MIT | was "Vitest 4" (amendment ADR-0001-A2) |
| E2E | @playwright/test | 1 | Apache-2.0 | |
| Property tests | fast-check | 4 | MIT | |
| Git hooks | lefthook | 2 | MIT | pre-commit/commit-msg/pre-push (T02) |
| Commit lint | @commitlint/cli + config-conventional | 21 | MIT | Conventional Commits + task-ref rule (T02) |
| Boundary lint | dependency-cruiser | 18 | MIT | module boundaries; **parses with swc** (TS7.0 API unsupported) (T02) |
| Boundary parser | @swc/core | 1 | Apache-2.0 | swc parser for dependency-cruiser (T02) |
| Node types | @types/node | 26 | MIT | matches Node 26 (T02) |
| Backups | wal-g | (release binary) | Apache-2.0 | pin tag in T06 |
| Host OS | Ubuntu LTS | **24.04** | — | see os-check.md |

All licences are MIT / Apache-2.0 / BSD-family — no copyleft obligations for a
distributed product.
