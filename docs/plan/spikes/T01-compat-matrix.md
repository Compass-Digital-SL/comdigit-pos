# T01 — Compatibility matrix

Every major dependency scored for ADR-0001. Versions are the latest published on
the npm registry as checked **2026-12-04** (`npm view <pkg> version/license`).
"LTS / dates" and maintenance notes combine the registry's `time.modified` with
public release-policy knowledge; anything not machine-verified in this session is
marked *(verify)*.

Scoring criteria (ADR-0001): **stable major ≥ 1 year or an LTS line · active
maintainers · security history · permissive licence (MIT/Apache/BSD) ·
compatible with the chosen runtime + compiler.**

## Runtime & language
| Dependency | Latest | Licence | LTS / dates | Maint. & security | Decision |
|---|---|---|---|---|---|
| Node.js | 24.15.0 *(installed)* / 26.x | MIT | 24 "Krypton" LTS → Apr 2028; 26 LTS since Oct 2026 *(verify)* | Mature (24) vs very new (26) | **Pin Node 24 LTS for v1.0.** Only Node 24 is installed on the dev machine, and 24 is LTS to Apr 2028 with the widest native-module support today. Node 26 is re-evaluated at the next runtime-upgrade task (ADR-0001 policy). Fallback *is* the choice here — recorded as an ADR-0001 amendment. |
| TypeScript | 7.0.2 | Apache-2.0 | 7.0 GA Jul 2026 | Native (Go) compiler; active | **Keep TS 7**, `strict`. Works with the toolchain; all our tsconfig is first-party. Watch third-party `.d.ts` that assume tsc 6 behaviour during T02. |

## API & data
| Dependency | Latest | Licence | Notes | Decision |
|---|---|---|---|---|
| Fastify | 5.12.8 | MIT | v5 stable >1 yr; large ecosystem | **Keep.** |
| Zod | 4.6.7 | MIT | v4 stable; `fastify-type-provider-zod` + OpenAPI | **Keep** (type provider in T05). |
| Drizzle ORM | 0.45.4 | Apache-2.0 | Pre-1.0 but widely used; `sqlite-proxy` enables one query layer over Postgres + SQLite | **Keep.** Pre-1.0 is the only yellow flag → pin exact, gate upgrades behind tests (Renovate `minimumReleaseAge`). |
| drizzle-kit | 0.31.11 | MIT | migrations/introspection | **Keep.** |
| Better Auth | 1.7.29 | MIT | v1 stable; argon2id, sessions, TOTP | **Keep.** Fallback stays `@node-rs/argon2` custom auth if a blocker appears in T07. |
| @node-rs/argon2 | 2.2.2 | MIT | native argon2id | **Keep** (fallback auth hash + PIN hashing). |
| pg-boss | 12.41.0 | MIT | Postgres-backed jobs | **Keep.** |
| PostgreSQL | 18 (image) | PostgreSQL (BSD-like) | current major | **Keep 18**; fallback 17. Validated in Prototype D (pending Docker run). |

## Front end
| Dependency | Latest | Licence | Notes | Decision |
|---|---|---|---|---|
| Next.js | 16.5.0 | MIT | App Router, React 19 | **Keep** (admin). |
| next-intl | 4.16.3 | MIT | i18n for Next 16 | **Keep.** |
| React / React DOM | 19.3.1 | MIT | stable | **Keep.** |
| Vite | 8.4.1 | MIT | POS bundler | **Keep.** ADR-0001 named "Vite" without a major; pin **8.x**. |
| @tanstack/react-router | 1.170.46 | MIT | POS routing | **Keep.** |

## Tauri (POS native)
| Dependency | Latest | Licence | Notes | Decision |
|---|---|---|---|---|
| @tauri-apps/cli | 2.13.0 | Apache-2.0 OR MIT | Tauri 2 | **Keep.** Build needs Rust + **MSVC C++ Build Tools** (see PROGRESS.md — the dev-machine blocker). |
| @tauri-apps/api | 2.13.0 | Apache-2.0 OR MIT | — | **Keep.** |
| @tauri-apps/plugin-sql | 2.7.0 | MIT OR Apache-2.0 | native SQLite | **Keep** (desktop + Android local DB). |
| @tauri-apps/plugin-barcode-scanner | 2.5.3 | MIT OR Apache-2.0 | Android camera | **Keep** (Prototype B, pending hardware). |

## PWA storage & scanning
| Dependency | Latest | Licence | Notes | Decision |
|---|---|---|---|---|
| @sqlite.org/sqlite-wasm | 3.54.1-build1 | Apache-2.0 | OPFS `opfs-sahpool` VFS | **Keep.** On-device OPFS persistence pending hardware (Prototype C). |
| zxing-wasm | 3.1.8 | MIT | BarcodeDetector fallback (iOS Safari) | **Keep.** |

## Tooling & tests
| Dependency | Latest | Licence | Notes | Decision |
|---|---|---|---|---|
| Biome | 2.6.10 | MIT OR Apache-2.0 | lint + format | **Keep** (`@biomejs/biome`). |
| Turborepo | 2.11.13 | MIT | monorepo tasks | **Keep.** |
| Vitest | 5.1.2 *(latest)* | MIT | unit | **Pin 5.x.** ADR-0001 said "Vitest 4"; 5 is current and Vite-8 aligned → **amendment: Vitest 5**. |
| @playwright/test | 1.65.2 | Apache-2.0 | E2E desktop+mobile | **Keep.** Needs `lean-ctx allow playwright-cli` before use. |
| fast-check | 4.11.0 | MIT | property tests | **Keep.** |

## Not on npm (validated elsewhere)
| Tool | Where decided | Decision |
|---|---|---|
| WAL-G | Prototype D `walg-pitr.sh` | **Keep**; pin a release tag in T06. |
| Ubuntu LTS | `spikes/prototype-d-server/os-check.md` | **24.04 LTS** for v1.0. |
| Caddy / Docker Compose | T06 blueprint | Keep. |

## Summary of decisions that change ADR-0001
1. **Runtime → Node 24 LTS** (the pre-agreed fallback), because Node 26 is not
   installed/validated here and 24 is LTS to Apr 2028. Recorded as an amendment.
2. **Vitest 5** instead of "Vitest 4" (current major, Vite-8 aligned).
3. **Vite pinned to 8.x**, **Ubuntu 24.04** chosen.
All other rows: **kept** as ADR-0001 specified.
