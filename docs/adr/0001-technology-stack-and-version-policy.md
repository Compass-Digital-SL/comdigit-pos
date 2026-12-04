# ADR-0001: Technology stack and version policy
- **Status:** Accepted. Exact versions are **provisional until T01** (technology validation spike) records the final pins below.
- **Date:** 2026-12-04

## Context
The team wants modern LTS technology, speed (the top priority alongside usability), low running cost for small and mid-sized customers, and a stack that doesn't change mid-project. Some candidates are very new (Node 26 LTS since Oct 2026; TypeScript 7 since Jul 2026), so maturity and compatibility must be proven before we lock them.

## Decision
| Area | Choice | Pre-agreed fallback |
|---|---|---|
| Runtime | Node.js 26 LTS | Node.js 24 LTS (supported to Apr 2028) |
| Language | TypeScript 7 (native compiler), strict mode | TypeScript 6 |
| Package manager / monorepo | pnpm (workspaces) + Turborepo | — |
| API | Fastify 5 + Zod 4 type provider + OpenAPI | Hono |
| ORM | Drizzle ORM (Postgres server; SQLite on POS via `sqlite-proxy`) | Kysely |
| Database | PostgreSQL 18 | PostgreSQL 17 |
| Staff auth | Better Auth | Custom auth on `@node-rs/argon2` + sessions |
| Jobs | pg-boss | — |
| Back office | Next.js 16 (App Router), React 19, Tailwind CSS v4, shadcn/ui, TanStack Query/Table, next-intl | — |
| POS | Vite + React 19 + TanStack Router; Tauri 2 (Windows desktop); PWA for mobile (R1). Native Tauri 2 Android deferred — ADR-0013-A1 | Electron (desktop) / Capacitor (Android) |
| POS local DB | SQLite (native in Tauri; SQLite-WASM/OPFS in PWA) | IndexedDB, PWA only |
| Lint / format | Biome 2 | ESLint + Prettier |
| Tests | Vitest 4, Playwright, fast-check, k6 | — |
| Backups | WAL-G | pgBackRest |
| Proxy / runtime | Caddy, Docker Compose, Ubuntu LTS (24.04 or 26.04; T01 decides) | — |
| Docs site | Astro Starlight | — |

**Version policy**
- T01 scores every major dependency on five criteria: a stable major for at least one year (or an LTS line), active maintainers, security history, licence (MIT/Apache/BSD preferred), and compatibility with the chosen runtime and compiler. It records the result in `docs/architecture/dependency-matrix.md` and pins exact versions here.
- If any **critical** dependency fails on Node 26 or TypeScript 7, we switch to that row's fallback for the whole repo. We never run mixed runtimes.
- Runtime upgrades (e.g. moving to the next Node LTS) are planned tasks with their own ADR amendment, never ad-hoc.
- Renovate keeps minor and patch updates flowing, subject to `minimumReleaseAge`.

## Consequences
- The team learns Fastify, Drizzle and Tauri. A small amount of Rust is needed for printing and storage plugins.
- No vendor lock-in: Supabase and Vercel are not required (see ADR-0003).

## Alternatives considered
- **Express 5:** about 1.5× slower than Fastify/Hono, and has no built-in schema validation.
- **NestJS:** heavier, and its abstractions add little to a modular monolith.
- **Supabase Auth/Realtime:** ties every customer instance to Supabase. Its one-global-user-per-email model doesn't suit per-tenant shoppers later.
- **Electron:** about 150 MB installer and high RAM on low-end POS PCs.

## Final pins (filled in by T01 — 2026-12-04)
Latest versions verified against the npm registry on 2026-12-04. Evidence and
scoring: `docs/plan/spikes/T01-compat-matrix.md`. Full pinned table:
`docs/architecture/dependency-matrix.md`.

| Package | Version | Notes |
|---|---|---|
| node | **26 LTS** (see A1) | Node v26.14.0 **validated** on the Prototype A path (native SQLite bench + power-pull, both PASS). Original ADR choice confirmed; full dependency-tree validation on 26 is T02/T03 CI. Node 24 LTS stays the fallback. Amendment [0001-A1](0001-A1-node-runtime-pin.md), status **Accepted**. |
| typescript | 7.0.2 (pin `^7`) | native compiler, `strict` |
| next | 16.5.0 (pin `^16`) | |
| fastify | 5.12.8 (pin `^5`) | |
| zod | 4.6.7 (pin `^4`) | |
| drizzle-orm | 0.45.4 (pin exact) | pre-1.0 → pin exact, gate upgrades behind tests |
| better-auth | 1.7.29 (pin `^1`) | |
| pg-boss | 12.41.0 (pin `^12`) | |
| react / react-dom | 19.3.1 (pin `^19`) | |
| vite | 8.4.1 (pin `^8`) | ADR named "Vite" without a major |
| @tanstack/react-router | 1.170.46 (pin `^1`) | |
| @tauri-apps/cli / api | 2.13.0 (pin `^2`) | build needs Rust + MSVC C++ build tools (see T01 PROGRESS) |
| @tauri-apps/plugin-sql | 2.7.0 (pin `^2`) | |
| @tauri-apps/plugin-barcode-scanner | 2.5.3 (pin `^2`) | |
| @sqlite.org/sqlite-wasm | 3.54.1-build1 (pin exact) | |
| zxing-wasm | 3.1.8 (pin `^3`) | |
| @biomejs/biome | 2.6.10 (pin `^2`) | |
| vitest | **5.1.2** (pin `^5`) | ADR said "Vitest 4"; 5 is current + Vite-8 aligned — amendment [0001-A2](0001-A2-vitest-5.md) |
| @playwright/test | 1.65.2 (pin `^1`) | |
| fast-check | 4.11.0 (pin `^4`) | |
| postgres image | **18** | fallback 17; **validated by Prototype D** (isolation + RLS + WAL-G PITR all PASS, 2026-12-04) |
| Ubuntu (host) | **24.04 LTS** | `spikes/prototype-d-server/os-check.md` |

## Amendments
- **[0001-A1](0001-A1-node-runtime-pin.md)** — Node runtime pin (Node 24 vs 26). **Accepted** — Node 26 validated, original choice confirmed.
- **[0001-A2](0001-A2-vitest-5.md)** — Vitest 4 → 5. **Accepted** (version pin within T01's mandate).
