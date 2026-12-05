-- 0003_api_skeleton — expand
-- Infrastructure tables the API skeleton (T05) needs in every customer DB:
--   * outbox            — transactional outbox dispatched by the worker role.
--   * idempotency_keys  — stored responses for replayed Idempotency-Key POSTs.
-- FORCE RLS, the tenant-isolation policy, the row_version trigger and per-role
-- grants are applied by migrate()/applyTenantPolicies from the schema registry
-- (both are tenantTable()s), not hand-written here.

CREATE TABLE outbox (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  row_version   bigint NOT NULL DEFAULT 0,
  topic         text NOT NULL,
  payload       jsonb NOT NULL DEFAULT '{}',
  status        text NOT NULL DEFAULT 'pending',
  attempts      integer NOT NULL DEFAULT 0,
  dispatched_at timestamptz
);

-- Pending-row scan leads with tenant_id (ADR-0005), then status, then age.
CREATE INDEX outbox_tenant_status_idx ON outbox (tenant_id, status, created_at);

CREATE TABLE idempotency_keys (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  row_version     bigint NOT NULL DEFAULT 0,
  idempotency_key text NOT NULL,
  request_hash    text NOT NULL,
  status          text NOT NULL DEFAULT 'pending',
  response_status integer,
  response_body   jsonb,
  method          text NOT NULL,
  url             text NOT NULL
);

-- One stored response per (tenant, key).
ALTER TABLE idempotency_keys
  ADD CONSTRAINT idempotency_keys_tenant_key_uq UNIQUE (tenant_id, idempotency_key);
