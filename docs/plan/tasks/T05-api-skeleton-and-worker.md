---
id: T05
title: API skeleton and worker
milestone: M1
fix_version: v0.1
size: M
components: [api]
labels: [security, performance]
depends_on: [T04]
prerequisites: []
jira: TBD
branch: feature/<jira>-api-skeleton
---
# T05 — API skeleton and worker

## Goal
Build the Fastify modular-monolith skeleton that every module plugs into, with security, validation, the tenant transaction plugin, the **route registry** (CI-checked), idempotency, the outbox and the worker role.

## Read first
- docs/adr/0002, 0005, 0016
- docs/architecture/overview.md (request flow), security.md

## Scope
**In:**
- App factory and config (Zod-validated env).
- pino with a redaction list; request ids.
- RFC 9457 errors.
- helmet headers, CORS allowlist, CSRF for cookie routes, rate-limit classes.
- OpenAPI generation from Zod.
- **Route registry**: `defineRoute({ method, url, module, permission, rateClass, schema: { body, query, params, response } })`.
- Tenant transaction plugin (`SET LOCAL`).
- `Idempotency-Key` support for POSTs.
- Outbox table + dispatcher (worker); pg-boss setup; `ROLE=api|worker`.
- Health/readiness endpoints; graceful shutdown.
- A non-root Dockerfile (distroless or slim, read-only rootfs).
- An `example` module showing the pattern.

**Out:** auth (T07); real permissions (T09; a stub guard here that T09 replaces).

## Deliverables
- `apps/api/src/{app.ts, config.ts, plugins/*, registry/*, modules/example/*, worker/*}`.
- `pnpm --filter api routes:check`: CI step that fails when any route lacks module, permission, rateClass, or request/response schemas.
- A `packages/sdk` generation script from OpenAPI (generation wired up; the full SDK grows with modules).

## Acceptance criteria
- [ ] A route without a permission or response schema fails `routes:check` in CI.
- [ ] Responses are validated; a handler returning an extra field strips or fails it (test).
- [ ] Every request runs inside a transaction with `app.tenant_id` set; a query outside it is impossible through the provided DB accessor (test).
- [ ] Repeating a POST with the same Idempotency-Key returns the stored response without re-executing.
- [ ] Outbox events written in a transaction are dispatched by the worker exactly once (at-least-once delivery + idempotent consumer test).
- [ ] Logs redact `authorization`, cookies, passwords, PINs, tokens, phone and email fields (test).
- [ ] Container runs as non-root; Trivy shows no high or critical findings.
- [ ] Hello-route latency ≤ 5 ms p95 locally (baseline for budgets).

## Tests
- Unit tests for plugins; integration tests with Postgres; `routes:check` fixture.

## Docs to update
- docs/manuals/developer/05-api-modules-and-routes.md (create)
- docs/architecture/overview.md (confirm request flow)
- docs/architecture/security.md (validation, headers, rate limits, logging rows)
