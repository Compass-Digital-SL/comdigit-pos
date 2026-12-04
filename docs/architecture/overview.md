# System overview

## Context
```
                 Owner phone / browser            Customers (receipt links, R5 storefront)
                        │                                   │
   Desktop POS (Tauri, Windows) ─┐               ┌──────────┘
   Phone POS (Tauri Android/PWA) ┼── HTTPS ──► Cloudflare ──► Caddy ──► admin (Next.js, shared per cell)
   Back office (browser)         ┘                             └──► api (Fastify) ──► Postgres (customer DB)
                                                                     worker (pg-boss) ─┘   │
                                                                                           └── WAL-G / dumps → R2
   instance-agent ◄── signed manifests/bundles ── Compass release store (R2) ◄── CI (GitHub Actions)
        └── heartbeat ──► fleet console (Compass ops)
```

## Components
| Component | Tech | Role |
|---|---|---|
| `apps/api` | Fastify 5, Zod 4, Drizzle, Better Auth | The single source of truth. Every write goes through it. Runs as role `api` or `worker` (pg-boss jobs, outbox dispatch, notifications, reports). |
| `apps/admin` | Next.js 16, React 19, Tailwind v4, shadcn/ui | Back office, owner mobile dashboard, platform tools. One container per cell; it serves every customer on that cell by hostname and calls that customer's API. |
| `apps/pos` | Vite, React 19, TanStack Router, Tauri 2 | Desktop POS (Windows), phone POS (Android), and PWA. Works offline from local SQLite. |
| `apps/agent` | Node (single binary build) | Pull-based updater, backups, restore tests, heartbeat (ADR-0004). |
| `apps/fleet` | Next.js | Compass fleet console: cells, customers, versions, licences, service periods, hosting renewals. |
| `packages/core` | Pure TS | Money, tax, pricing, discounts, loyalty, numbering, barcode parsing. Shared by server and POS. |
| `packages/contracts` | Zod | DTOs and sync command schemas: the wire contract. |
| `packages/db` | Drizzle | Schema, migrations, RLS policies, seeds, synthetic data, isolation tests. |
| `packages/modules` | TS | Module registry, permissions catalogue, settings schemas, templates. |
| `packages/printing` | TS + Rust plugin | Template model → ESC/POS, ZPL/TSPL, HTML, PDF. |

## Modules (bounded contexts inside the API)
identity · tenancy · access (RBAC, overrides) · licensing-settings · catalog · pricing · inventory (ledger, serials, batches) · purchasing · sales · payments · shifts · customers-credit · loyalty · pharmacy · reporting · notifications-receipts · integrations · sync · audit · platform · files.

**Rules:**
- A module owns its routes, services, tables and events. It calls other modules only through their exported service interface or via outbox events. A lint boundary rule (dependency-cruiser or Biome plugin, T02) enforces this.
- A module's routes register in the **route registry** with `permission`, `module`, `rateClass`, `body/query/params` schemas and a `response` schema. CI fails a route that is missing any of these (T05).

## Request flow (API)
1. Caddy terminates TLS (behind Cloudflare) and routes by hostname to the customer's API container.
2. Fastify hooks run in order: request id → security headers → rate limit (by class) → auth (session cookie or device token) → licence/module guard → permission guard → Zod validation.
3. The **tenant transaction plugin** opens a transaction and runs `SET LOCAL app.tenant_id`, `app.user_id`, `app.location_id`. Every query in the request runs inside it, so RLS applies.
4. The handler calls the module service. Domain calculations use `packages/core`.
5. State changes and the **outbox** row commit in the same transaction. The worker dispatches outbox events (notifications, SSE via `pg_notify`, webhooks in R2).
6. The response is validated against its schema. Errors use RFC 9457 problem+json.

## POS flow (summary)
The POS reads only its local SQLite. A sale is a local transaction: lines + tenders + journal line + outbox command. The sync client pushes commands and pulls deltas in the background. Details: [sync-protocol.md](sync-protocol.md).

## Environments
| Env | Where | Updated by |
|---|---|---|
| local | Docker Compose on the dev machine | developer |
| staging | Compass staging cell | agent, channel `staging`, every merge to `main` |
| demo/training | Compass demo cell (multi-tenant DB) | agent, channel `beta` |
| customer | Compass cell or self-owned server | agent, customer's channel, inside the maintenance window |
