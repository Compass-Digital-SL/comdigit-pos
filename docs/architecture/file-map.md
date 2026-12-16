# File map

Where things live, so a task can open the right file first. Keep this under 40 lines.

| What | Where |
|---|---|
| API entry, app builder, config + env parsing | `apps/api/src/{main,app,config}.ts` |
| Route list (one `*Routes` array per module) | `apps/api/src/routes.ts` |
| Route registry: `defineRoute`, rate classes, CI check | `apps/api/src/registry/`, `routes-check.ts` |
| Request pipeline, tenant context (`SET LOCAL`), idempotency, outbox | `apps/api/src/{register-routes,context,db,idempotency,outbox}.ts` |
| API modules (`index` / `routes` / `service` each) | `apps/api/src/modules/<name>/` |
| Auth (Better Auth mount, staff identity, tokens) | `apps/api/src/auth-mount.ts`, `modules/identity/` |
| RBAC, overrides · audit log · tenancy | `modules/access/` · `modules/audit/` · `modules/tenancy/` |
| Modules, licence, settings, capabilities | `modules/settings/` + `packages/modules/src/` |
| Email adapters (SMTP, Resend, Brevo, capture) | `modules/notifications/email/` |
| Reference module for tests (not registered in prod) | `modules/example/` |
| Fastify plugins: security headers, CORS/CSRF, rate limit, permission guard, OpenAPI | `apps/api/src/plugins/` |
| Background worker (pg-boss, outbox dispatch) | `apps/api/src/worker/` |
| Errors · logger (pino redaction) | `apps/api/src/errors.ts` · `logger.ts` |
| Drizzle schema (one file per context) + RLS helpers | `packages/db/src/schema/` |
| SQL migrations · expand/contract lint | `packages/db/migrations/` · `packages/db/src/lint/` |
| Seeds · synthetic data · provisioning | `packages/db/src/{seed,synthetic}/`, `provision.ts` |
| Test harness + tenant isolation tests | `packages/db/src/testing/` |
| Shared Zod DTOs | `packages/contracts/src/` |
| Pure domain logic (money, tax, pricing…) | `packages/core/src/` |
| Typed SDK (generated from `packages/sdk/openapi.json`) | `packages/sdk/src/` |
| Design system, hotkeys, layout, camera scanner | `packages/ui/src/` |
| i18n catalogs (en, si, ta) | `packages/i18n/src/catalogs/` |
| Shared tsconfig / biome / vitest presets | `packages/config/` |
| Admin back office (Next.js app router) | `apps/admin/src/{app,components,lib,i18n}/` |
| Instance agent (signed pull updates) | `apps/agent/src/` (`update/` = state machine) |
| Placeholders, not built yet | `apps/pos` (T21), `apps/fleet`, `apps/docs` (T45), `packages/printing` (T26) |
| Env vars | `.env.example`, `apps/admin/.env.example`; parsed in `apps/api/src/config.ts`, `packages/db/src/env.ts` |
| Infra: cloud-init, compose, WAL-G | `infra/` |
| CI / release | `.github/workflows/`, `release-please-config.json` |
| Plan: status · tasks · handoffs · master plan sections | `docs/plan/{PROGRESS.md,tasks/,handoffs/,master/}` |
