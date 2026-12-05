-- 0007_modules_licence_settings — expand (T10: modules, licence and settings)
--
-- Feature availability comes from an Ed25519-signed licence (ADR-0010) and the
-- per-tenant module enablement state, and settings are hierarchical
-- (platform → tenant → location → terminal), schema-validated (ADR-0017). The
-- module registry, licence format and settings schemas are code
-- (@comdigit/modules); these tables hold a tenant's *installed* licence, its
-- module on/off choices and its stored setting overrides.
--
-- All three are built on the standard tenantTable columns and registered in
-- packages/db/src/schema/licensing.ts, so migrate()/applyTenantPolicies gives
-- each ENABLE + FORCE ROW LEVEL SECURITY, the tenant_isolation policy, the
-- row_version trigger and the per-role grants automatically — there is
-- deliberately no per-table policy/trigger/grant SQL here.

-- Installed licences --------------------------------------------------------
-- The signed licence file installed for this tenant. A new row is inserted on
-- each install/replace (history is kept — licence changes are audited); the
-- "current" licence is the row with the highest row_version. The signed payload
-- and detached signature are stored verbatim so the licence can be re-verified
-- offline at any time; the denormalised columns mirror the payload for querying.
CREATE TABLE tenant_licences (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL,
  customer_id   text NOT NULL,
  instance_id   text NOT NULL,
  channel       text NOT NULL,
  payload       jsonb NOT NULL,
  signature     text NOT NULL,
  service_until timestamptz NOT NULL,
  hosting_until timestamptz,
  expires_at    timestamptz NOT NULL,
  installed_by  text,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  row_version   bigint NOT NULL DEFAULT 0
);
CREATE INDEX tenant_licences_tenant_rowversion_idx ON tenant_licences (tenant_id, row_version DESC);

-- Module enablement ---------------------------------------------------------
-- One row per module the tenant has an explicit choice for. A licensable module
-- with no row defaults to enabled when licensed; a disabled row turns it off
-- (its routes then return 403 and it drops out of capabilities). Always-on
-- modules are never stored here.
CREATE TABLE tenant_modules (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  module_id   text NOT NULL,
  enabled     boolean NOT NULL DEFAULT true,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX tenant_modules_tenant_module_key ON tenant_modules (tenant_id, module_id);

-- Settings overrides --------------------------------------------------------
-- A stored partial override for a module at one scope. The platform level is
-- the module schema's defaults (not stored); tenant/location/terminal overrides
-- live here as a JSONB partial and are merged most-specific-wins at read time,
-- then validated against the module schema. scope_id is the location/terminal
-- id for those scopes, NULL for tenant scope.
-- The scope is a Postgres enum (its first label, 'tenant', is a scope with no
-- scope_id, which also lets the generated isolation probe insert cleanly).
CREATE TYPE settings_scope AS ENUM ('tenant', 'location', 'terminal');
CREATE TABLE tenant_settings (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  module_id   text NOT NULL,
  scope       settings_scope NOT NULL,
  scope_id    uuid,
  values      jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0,
  -- tenant scope has no scope_id; location/terminal scopes require one.
  CONSTRAINT tenant_settings_scope_id_chk CHECK (
    (scope = 'tenant' AND scope_id IS NULL) OR (scope <> 'tenant' AND scope_id IS NOT NULL)
  )
);
-- One override row per (module, scope, scope_id); NULL scope_id collapses to the
-- nil UUID so a duplicate tenant-scope row is rejected.
CREATE UNIQUE INDEX tenant_settings_unique_key ON tenant_settings (
  tenant_id, module_id, scope,
  COALESCE(scope_id, '00000000-0000-0000-0000-000000000000'::uuid)
);
