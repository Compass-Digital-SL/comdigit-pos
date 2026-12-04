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
| POS | Vite + React 19 + TanStack Router; Tauri 2 (Windows desktop, Android); PWA | Electron (desktop) / Capacitor (Android) |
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

## Final pins (filled in by T01)
| Package | Version | Notes |
|---|---|---|
| node | _tbd_ | |
| typescript | _tbd_ | |
| next | _tbd_ | |
| fastify | _tbd_ | |
| drizzle-orm | _tbd_ | |
| better-auth | _tbd_ | |
| @tauri-apps/cli | _tbd_ | |
| postgres image | _tbd_ | |
