-- 0001_init — expand
-- The sample tenant table proving the helpers. FORCE RLS, the tenant-isolation
-- policy, the row_version trigger and per-role grants are applied by
-- migrate()/applyTenantPolicies from the schema registry, not hand-written here.

CREATE TABLE example_items (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0,
  name        text NOT NULL,
  sku         text,
  price       bigint,
  currency    char(3) NOT NULL DEFAULT 'LKR',
  on_hand     numeric(14,3),
  note        text
);

-- Tenant-owned indexes lead with tenant_id (ADR-0005).
CREATE INDEX example_items_tenant_idx ON example_items (tenant_id);
