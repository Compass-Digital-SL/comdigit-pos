-- 0011_import — expand (T16: import/export and data migration tooling)
--
-- Onboarding data migration (MASTER-PLAN §13): an import is a background job
-- with a dry run and a row-level validation report, re-runnable without
-- duplicating (the entity adapters upsert by natural key). Two tables:
--
--   import_jobs      one row per upload: the entity, file format, saved column
--                    mapping, the raw bytes (kept until commit so the worker can
--                    re-read them), progress counters and a capped sample of the
--                    row errors. A job moves pending → validating → validated
--                    (dry run) → committing → committed, or → failed.
--   import_mappings  a named, reusable column mapping per entity (so the next
--                    file from the same source system maps in one click).
--
-- Both carry the standard tenantTable columns and are registered in
-- packages/db/src/schema/import.ts, so migrate()/applyTenantPolicies gives each
-- ENABLE + FORCE ROW LEVEL SECURITY, the tenant_isolation policy, the row_version
-- trigger and the per-role grants automatically. Neither is a ledger (the
-- *opening balances* an import creates are written to the real ledgers by the
-- stock/credit/loyalty adapters in T17/T18/T31/T32); these two tables are
-- ordinary mutable job state, so no appendOnly.

-- Value sets as Postgres enums (the isolation probe reads the first label).
CREATE TYPE import_format AS ENUM ('csv', 'xlsx');
CREATE TYPE import_job_status AS ENUM (
  'pending', 'validating', 'validated', 'committing', 'committed', 'failed'
);

-- Import jobs ---------------------------------------------------------------
CREATE TABLE import_jobs (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL,
  entity         text NOT NULL,
  format         import_format NOT NULL DEFAULT 'csv',
  filename       text,
  status         import_job_status NOT NULL DEFAULT 'pending',
  dry_run        boolean NOT NULL DEFAULT true,
  mapping        jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- The uploaded file's bytes. Kept until the job commits (then nulled) so the
  -- worker can re-read the exact source for the commit pass. Nullable so the
  -- generated isolation probe inserts cleanly.
  source_bytes   bytea,
  total_rows     integer NOT NULL DEFAULT 0,
  processed_rows integer NOT NULL DEFAULT 0,
  ok_rows        integer NOT NULL DEFAULT 0,
  error_rows     integer NOT NULL DEFAULT 0,
  duplicate_rows integer NOT NULL DEFAULT 0,
  -- A capped sample of {row, column, reason} (the full set can be enormous).
  errors         jsonb NOT NULL DEFAULT '[]'::jsonb,
  -- Human message on failure (e.g. a mapping/header problem that stopped the run).
  message        text,
  created_by     uuid,
  started_at     timestamptz,
  finished_at    timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  row_version    bigint NOT NULL DEFAULT 0,
  CONSTRAINT import_jobs_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT import_jobs_rows_nonneg CHECK (
    total_rows >= 0 AND processed_rows >= 0 AND ok_rows >= 0
    AND error_rows >= 0 AND duplicate_rows >= 0
  )
);
CREATE INDEX import_jobs_tenant_status_idx ON import_jobs (tenant_id, status);
CREATE INDEX import_jobs_tenant_created_idx ON import_jobs (tenant_id, created_at DESC);

-- Saved column mappings -----------------------------------------------------
CREATE TABLE import_mappings (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  entity      text NOT NULL,
  name        text NOT NULL,
  mapping     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0,
  CONSTRAINT import_mappings_tenant_id_id_key UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX import_mappings_tenant_entity_name_key
  ON import_mappings (tenant_id, entity, name);
