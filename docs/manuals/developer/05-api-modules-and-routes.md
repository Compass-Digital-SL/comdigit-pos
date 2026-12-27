# API, modules and routes (developer manual)

How the `apps/api` Fastify modular monolith is built and how to add a module.
Built in T05. See ADR-0002 (modular monolith), ADR-0005 (tenant isolation),
ADR-0016 (security baseline), and `docs/architecture/overview.md` (request flow).

## Running it

```bash
docker compose -f docker-compose.dev.yml up -d pg   # Postgres 18
# App connects as the app role of a provisioned customer DB (see @comdigit/db).
ROLE=api DATABASE_URL=postgres://app_<slug>:<pw>@localhost:5432/db_<slug> \
  pnpm --filter @comdigit/api start
```

`ROLE` selects what the process runs (ADR-0002): `api`, `worker`, or `api,worker`
for a small single-process instance. Config is validated at boot by Zod
(`src/config.ts`); a bad environment fails fast.

## The request pipeline (per route)

Every registry route runs through, in order (`src/register-routes.ts`):

1. **Request id** — `genReqId` mints a UUIDv7; echoed as `x-request-id`.
2. **Security headers / CORS / CSRF** — `src/plugins/security.ts` (helmet, CORS
   allowlist, cookie + CSRF for cookie routes).
3. **Rate limit** — by the route's `rateClass` (`src/plugins/rate-limit.ts`).
4. **Identity** — `resolveIdentity` derives the user from the Better Auth session
   (T07), the only source of identity, and answers **401** before the body is read
   when there is none, unless the route is `public`. It also
   resolves the active tenant with `resolveTenantId` (T08): on a single-tenant
   instance the tenant is fixed by `TENANT_ID` (instance config);
   on a shared DB (`MULTI_TENANT`) it comes from `x-tenant-id`. `x-location-id`
   names the active location; no header can name the user.
5. **Membership gate + RBAC resolution (T08/T09)** — for an authenticated user,
   `TenantDatabase.resolveAccess` runs once, resolving (a) whether they have an
   **active membership** of the tenant or platform-admin status, and (b) their
   **effective permission set** and **discount ceiling** at the request's
   location (union of all-location grants and grants for that location, from
   `role_assignments`→`role_permissions`). On any module except `identity` (which
   is pre-organisation) a non-member is **403**. The result is cached on the
   request, so the guard is an O(1) `Set` check. Cross-tenant *resource* access
   is denied separately by RLS — another tenant's row is invisible, so it reads
   as **404, not 403**.
6. **Permission guard (T09)** — `enforcePermission` (`src/plugins/permission-guard.ts`)
   denies by default: a non-self route on a non-`identity` module requires the
   route's `permission` in the resolved set (platform admins bypass; self-service
   permissions — own identity/permissions, override request — pass for any
   member). The permission catalogue and system roles live in
   `@comdigit/modules`; `routes:check` + `routes.permissions.test.ts` assert every
   route's permission is a governed key. `x-deny-permissions` remains a testing
   seam that forces a 403. A request with no user is refused (401);
   only a `public` route called without a session skips the guard.
   `assertRequestLocations` then refuses (403) any `locationId` or `locationIds`
   in the body, query or path that the route's permission does not cover (see
   "Location limits").
7. **Tenant transaction** — `TenantDatabase.runInTenantTx` opens a transaction,
   runs `SET LOCAL app.tenant_id` (and `app.user_id` / `app.location_id`), and
   hands the handler a branded `TenantTx`. **This is the only query handle** —
   there is no un-scoped query path, so RLS always applies (ADR-0005).
8. **Idempotency** — for `POST` with an `Idempotency-Key`, the lookup, side
   effects and stored response share the transaction (`src/idempotency.ts`).
9. **Handler** → module service → (optional) `enqueueOutbox` in the same tx.
10. **Validation** — request and response are validated against the route's Zod
   schemas; unknown response fields are stripped. Errors are RFC 9457
   `application/problem+json` (`src/errors.ts`).

## The route registry

Declare every route with `defineRoute` (`src/registry/define-route.ts`):

```ts
import { z } from "zod";
import { defineRoute } from "../../registry/define-route.js";

export const getThing = defineRoute({
  method: "GET",
  url: "/things/:id",
  module: "things",             // bounded context (ADR-0002)
  permission: "thing.read",     // enforced by T09
  rateClass: "read",            // auth | write | read | sync | public
  summary: "Get a thing.",
  schema: {
    params: z.object({ id: z.string().uuid() }),
    response: z.object({ thing: z.object({ id: z.string(), name: z.string() }) }),
  },
  handler: async (ctx, input) => ({ thing: await getById(ctx.tx, input.params.id) }),
});
```

`pnpm --filter api routes:check` (CI, T03) **fails** when any route is missing
its `module`, `permission`, `rateClass` or request/response schema, or when two
routes collide. The same check runs as a unit test (`registry/check.test.ts`).

Routes need a signed-in user by default. `public: true` lifts that, and is a
security decision: add the route to the list in
`src/require-session.integration.test.ts` and to `docs/architecture/security.md`.

### Location limits

A role is granted for every location or for one, so each permission has its own
set of locations (`ctx.access.grants`). The header check covers only the active
location. `src/location-scope.ts` covers the rest, always against the route's own
permission:

| The route… | What to do |
|---|---|
| takes `locationId` or `locationIds`, at any depth | Nothing: the pipeline checks it |
| takes a location under another name (`toLocationId`, `scopeId`) | Call `assertLocationAllowed(ctx, id)` in the service, then list the field in `location-fields.test.ts`, which fails until you do |
| finds a record by id | Load it, then `assertLocationAllowed(ctx, row.location_id)` before returning or changing it |
| lists records, or takes an optional location | Filter with `permittedLocations(ctx)` (`null` = all): `where (${locs}::uuid[] is null or location_id = any(${locs}::uuid[]))`, in the count query too |
| changes something that applies at every location (tenant settings, a new location) | `assertLocationAllowed(ctx, null)`: only an all-locations role passes |
| sets a default price (one with no location) | `await assertDefaultPricesAllowed(ctx)`: as above, but a role at the tenant's only location also passes. Screens read `canSetDefaultPrices` from `/me/capabilities` |
| names a terminal | `await assertTerminalAllowed(ctx, terminalId)` |

A record that is not at any location yet, such as a new serial, stays visible to
everyone with the permission. Add each new location-taking route to
`location-scope.integration.test.ts`.

### Rate-limit classes

`src/registry/rate-classes.ts`: `auth` (10/min), `write` (120/min), `read`
(600/min), `sync` (1200/min), `public` (60/min). Tuned in T42. The 429 body is
an RFC 9457 problem document.

## Adding a module

A module owns its routes, services, schemas and tables (ADR-0002); it talks to
other modules only through their exported service interface or via outbox
events. The boundary is enforced by `dependency-cruiser` (`pnpm run boundaries`).

1. `src/modules/<name>/schemas.ts` — Zod DTOs (real modules put shared ones in
   `packages/contracts`).
2. `src/modules/<name>/service.ts` — business logic; every function takes a
   `TenantTx`. Use `packages/core` for domain calculations (money, tax, …).
3. `src/modules/<name>/routes.ts` — `defineRoute(...)`; export `<name>Routes`.
4. `src/modules/<name>/index.ts` — export the public service + routes only.
5. Add `...<name>Routes` to `src/routes.ts`.

See `src/modules/example/` for the reference implementation (list / get / create,
with Idempotency-Key and an outbox event on create). It is **not** in `src/routes.ts`,
so it never ships as a live route: `app.integration.test.ts` registers it with
`buildApp(config, { extraRoutes: exampleRoutes })` to exercise the request pipeline.

Split a service that grows past ~300 lines along its concerns and keep
`service.ts` as the re-exporting surface (see `src/modules/settings/`: `licensing`,
`module-state`, `settings`, `capabilities`, `cache`). Shared integration-test
helpers (`testConfig`, `insertUser`, `headerIdentity`) live in `src/test-support.ts`.
To call routes as a user without signing in, build the app with
`testIdentity: headerIdentity` and send `x-user-id`; production mode refuses it.

## Outbox and the worker

A state change and its outbox row commit together (`enqueueOutbox`). The worker
role (`src/worker/`) drains each tenant's pending outbox under its tenant GUC
with `FOR UPDATE SKIP LOCKED`, delivering through an **idempotent consumer**:
at-least-once delivery, exactly-once effects. Background jobs run on pg-boss,
which manages its own schema and so connects with a schema-creating role
(`PGBOSS_DATABASE_URL`, the migrator in a real instance), never the app role.

> **T05 stub:** tenant discovery for the dispatcher is injected. Wiring it to
> enumerate the DB's tenants is a follow-up for the tenancy module (T08).

## OpenAPI and the SDK

`@fastify/swagger` + `fastify-type-provider-zod` generate an OpenAPI 3.1 document
from the route schemas, served at `GET /openapi.json`. Emit it to disk with
`pnpm --filter @comdigit/api openapi:emit` (→ `packages/sdk/openapi.json`), then
`pnpm --filter @comdigit/sdk generate` regenerates the typed endpoint manifest.
The full typed client grows as modules add routes.

## Health and shutdown

`GET /healthz` (liveness, no DB) and `GET /readyz` (checks the DB; 503 when down)
are infrastructure routes — no tenant scope, no auth, excluded from OpenAPI. The
process installs a graceful shutdown on SIGTERM/SIGINT that drains HTTP and the
worker.

## Container

`apps/api/Dockerfile` is a multi-stage build on `node:26-bookworm-slim`, running
as the non-root `node` user, designed for `--read-only` rootfs plus a tmpfs for
`/tmp`. It ships production dependencies only: `scripts/docker/prune-optional-peers.mjs`
removes what only optional peers pull in, so list everything the API loads at
runtime under `dependencies`. Scan with `trivy image --ignore-unfixed <tag>`; the
image must have no fixable high or critical findings (ADR-0016).
