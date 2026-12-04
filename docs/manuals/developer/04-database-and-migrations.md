# Database and migrations (`packages/db`)

`@comdigit/db` owns the database foundation: the Drizzle schema, the
expand/contract migration runner, the row-level-security (RLS) framework,
per-customer database/role provisioning, seeds, the synthetic data generator and
the generated isolation test harness. Every tenant table later tasks build
inherits the isolation guarantees proven here.

See ADR-0003 (database per customer), ADR-0005 (RLS defence in depth) and
ADR-0008 (money/quantity), and `docs/architecture/data-model.md`.

## Model at a glance

- **One database per customer** — `db_<slug>`, owned by `migrator_<slug>`. The app
  connects as `app_<slug>` (no BYPASSRLS, no DDL, CONNECT to its own DB only);
  reports/exports use `readonly_<slug>`. `CONNECT` is revoked from `PUBLIC`, so a
  role from one customer cannot even connect to another customer's DB.
- **RLS FORCE on every tenant table**, policy
  `tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid` for both
  `USING` and `WITH CHECK`. The API sets `app.tenant_id` (and `app.user_id`) with
  `SET LOCAL` / `set_config(..., true)` inside each request transaction; with it
  unset, RLS returns zero rows.
- **IDs** are UUIDv7 (Postgres 18 native `uuidv7()`, client-generatable too).
  **Money** is `bigint` minor units + `currency char(3)` default LKR.
  **Quantities** are `numeric(14,3)`. No floats for money, ever.
- **`row_version`** comes from a per-DB sequence set by the `set_row_version`
  trigger (SECURITY DEFINER) on every insert/update; `updated_at` is bumped on
  update. Synced tables order by it.
- **Append-only ledgers** grant the app role INSERT + SELECT only — UPDATE and
  DELETE are revoked.

## Defining a tenant table

Use the helper — never hand-roll RLS:

```ts
import { tenantTable, money, currency, quantity } from "@comdigit/db";
import { text } from "drizzle-orm/pg-core";

export const widgets = tenantTable("widgets", {
  name: text("name").notNull(),
  price: money("price"),
  currency: currency(),
  onHand: quantity("on_hand"),
});

// An append-only ledger:
export const stockMovements = tenantTable(
  "stock_movements",
  { qty: quantity("qty"), reason: text("reason").notNull() },
  { appendOnly: true },
);
```

`tenantTable()` adds the standard columns (`id`, `tenant_id`, `created_at`,
`updated_at`, `row_version`) and **registers** the table. Add its module to
`src/schema/index.ts`. Then:

1. Write a plain-SQL migration in `packages/db/migrations/` that `CREATE`s the
   table (columns only — not RLS/triggers/grants). SQL is the reviewable source
   of truth for DDL.
2. `migrate()` applies the FORCE-RLS policy, the `row_version` trigger and the
   per-role grants to every registered table automatically, from the registry.

A tenant table that ships *without* the helper (no RLS) is caught by the
generated isolation suite.

## Migrations: expand/contract only

Migrations must stay compatible with the previous API version and with POS
clients one protocol version back (N-1). So:

- **Expand** migrations (the default) add tables/columns and backfill. A
  destructive change — `DROP TABLE`, `DROP COLUMN`, `RENAME` — is **rejected** in
  an expand migration by the lint.
- **Contract** migrations drop/rename, and ship one release later, once no N-1
  client remains. Name the file `*.contract.sql` and mark each destructive
  statement with an inline `--@contract-ok: <reason>`.

Migrations are immutable once applied: the runner records a checksum in
`_db_migrations` and refuses a file that changed. Fix forward with a new file.

Lint locally with the Vitest suite (runs under `pnpm verify`) or
`pnpm --filter db build && pnpm --filter db lint:migrations`.

## Provisioning

```ts
import { createCustomerDatabase, dropCustomerDatabase, migrate } from "@comdigit/db";

const creds = await createCustomerDatabase("acme");   // roles + DB + grants
await migrate(creds.roles.migrator.url, "acme");       // schema + RLS + triggers
// creds.roles.app.url / readonly.url are least-privilege connection strings.

await dropCustomerDatabase("acme"); // TESTS ONLY — production data is never dropped.
```

Slugs are validated (`^[a-z][a-z0-9_]{1,30}$`) before they ever become SQL
identifiers — the single chokepoint that makes identifier interpolation safe.
The T38 provisioning wizard and the agent (T06/T39) drive these functions.

## Seeds and synthetic data

- **Seeders** (`defineSeeder` / `runSeeders`) run inside a transaction with the
  tenant GUC set, so they are subject to RLS. Template (YAML) seeding builds on
  this in T10/T38.
- **Synthetic generator** (`generateSynthetic`) fills a `synthetic` schema with
  product-/barcode-like rows at scale (10k products + 30k barcodes in well under
  30 s); T42 repoints it at the real catalog tables for the performance data set.

## Testing against real Postgres 18

Integration tests (`*.integration.test.ts`) need a real Postgres 18:

```bash
docker compose -f docker-compose.dev.yml up -d pg   # local Postgres 18
pnpm --filter db test:integration
```

The harness (`@comdigit/db/testing`) provisions a throwaway customer DB per test
file, migrates it, hands back role-scoped clients and tears everything down in
`cleanup()`. `asTenant(sql, tenantId, fn)` runs a block in a transaction with
`app.tenant_id` set, exactly as the API does.

**Connection config** (admin/superuser, used only by provisioning and tests):
`DATABASE_ADMIN_URL`, else discrete `PGHOST`/`PGPORT`/`PGUSER`/`PGPASSWORD`/
`PGDATABASE`, else local defaults (`localhost:5432`, `postgres`/`postgres`). If
port 5432 is taken locally, run Postgres on another port and point
`DATABASE_ADMIN_URL` at it. The app itself never uses the admin connection — it
connects as `app_<slug>`.

### What the generated isolation suite proves

For every table with a `tenant_id` column, introspected from the live catalog:
FORCE RLS is on and a policy exists; as the app role with tenant A set, select,
update and delete of tenant B's rows affect **0 rows**, and an insert carrying
tenant B's id is rejected; append-only tables deny the app role UPDATE/DELETE; a
table without FORCE RLS fails the suite. Separately: the app role has no
BYPASSRLS and no DDL; `app_a` cannot connect to `db_b`; `row_version` increases
monotonically across insert and update.
