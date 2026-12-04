-- T01 Prototype D — RLS FORCE + SET LOCAL per request (ADR-0005).
-- A tenant-scoped table with FORCE ROW LEVEL SECURITY, the policy reading
-- app.tenant_id set with SET LOCAL inside each transaction. Index leads with
-- tenant_id (CLAUDE.md data rules).

\connect cust_a

CREATE TABLE products (
  tenant_id   uuid        NOT NULL,
  id          uuid        NOT NULL,
  sku         text        NOT NULL,
  price_minor bigint      NOT NULL,
  PRIMARY KEY (tenant_id, id)
);
CREATE INDEX products_tenant_sku ON products (tenant_id, sku);

ALTER TABLE products ENABLE ROW LEVEL SECURITY;
ALTER TABLE products FORCE ROW LEVEL SECURITY;  -- applies even to the table owner

-- Policy: a row is visible/writable only when it matches the request's tenant.
-- NULLIF(...,'') is required, not just current_setting(...,true): after a
-- SET LOCAL in an earlier transaction the GUC reverts to an EMPTY STRING (not
-- unset), and ''::uuid throws. NULLIF makes a missing/blank tenant deny by
-- default (0 rows) instead of erroring. (Found in the T01 Prototype D run.)
CREATE POLICY tenant_isolation ON products
  USING      (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid)
  WITH CHECK (tenant_id = NULLIF(current_setting('app.tenant_id', true), '')::uuid);

GRANT SELECT, INSERT, UPDATE, DELETE ON products TO app_a;

-- Seed two tenants' rows. This init script runs as the postgres superuser,
-- which has BYPASSRLS, so the policy does not filter these bootstrap inserts.
-- The app role (app_a) is NOBYPASSRLS, so it is fully subject to the policy.
INSERT INTO products (tenant_id, id, sku, price_minor) VALUES
  ('11111111-1111-1111-1111-111111111111', gen_random_uuid(), 'T1-A', 100),
  ('11111111-1111-1111-1111-111111111111', gen_random_uuid(), 'T1-B', 200),
  ('22222222-2222-2222-2222-222222222222', gen_random_uuid(), 'T2-A', 300);
