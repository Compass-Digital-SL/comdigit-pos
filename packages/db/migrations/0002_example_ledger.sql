-- 0002_example_ledger — expand
-- Append-only ledger fixture. The INSERT-only grant (no UPDATE/DELETE for the
-- app role), FORCE RLS, policy and row_version trigger are applied from the
-- registry by migrate()/applyTenantPolicies.

CREATE TABLE example_ledger (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0,
  kind        text NOT NULL,
  amount      bigint,
  memo        text
);

CREATE INDEX example_ledger_tenant_idx ON example_ledger (tenant_id);
