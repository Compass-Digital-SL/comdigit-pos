-- 0005_tenancy — expand (T08: tenancy and organisation)
--
-- The tenant-scoped organisation model (ADR-0003, ADR-0005; data-model.md
-- "tenancy"): tenants, their locations, the terminals at each location, and the
-- staff memberships that link a Better Auth user (0004) to a tenant.
--
-- Every table here carries the standard tenantTable columns (id, tenant_id,
-- created_at, updated_at, row_version) and is registered in
-- packages/db/src/schema/tenancy.ts, so migrate()/applyTenantPolicies gives each
-- one ENABLE + FORCE ROW LEVEL SECURITY, the tenant_isolation policy, the
-- row_version trigger and the per-role grants automatically — there is
-- deliberately no per-table policy/trigger/grant SQL in this file.
--
-- platform_admin is deliberately NOT a tenant table: it lists the Compass staff
-- (the "platform role", separate from any tenant role) who may act across
-- tenants, exactly like the Better Auth identity tables (0004) it references.
-- It has no tenant_id, so the generated isolation suite ignores it, and the
-- app_<slug> role gets CRUD on it through the ALTER DEFAULT PRIVILEGES set at
-- provisioning (packages/db/provision.ts).
--
-- No child table carries a foreign key to tenants.tenant_id: the tenant is
-- addressed only through the RLS GUC (app.tenant_id), exactly as example_items
-- is, so the generated isolation probe can insert a probe row keyed by tenant_id
-- alone. Hierarchy integrity (a location belongs to a real tenant) is upheld by
-- the provisioning/seed path and the service layer, not a DB FK.

-- Constrained value sets as Postgres enums. The isolation probe reads a valid
-- label from pg_enum, and the API validates the same sets with Zod (contracts).
CREATE TYPE terminal_kind AS ENUM ('desktop', 'phone', 'pwa');
CREATE TYPE terminal_status AS ENUM ('pending', 'active', 'revoked');
CREATE TYPE membership_status AS ENUM ('pending', 'active', 'revoked');

-- Tenants -------------------------------------------------------------------
-- A tenant's own id *is* its tenant_id (self-tenancy): a tenant transaction
-- (app.tenant_id = T) sees exactly its own tenant row. id = tenant_id is set by
-- the provisioning/seed path and the service; it is intentionally NOT a CHECK,
-- so the generic isolation probe (which only knows tenant_id) can still insert.
CREATE TABLE tenants (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL,
  name           text NOT NULL,
  legal_name     text,
  tin            text,
  vat_registered boolean NOT NULL DEFAULT false,
  timezone       text NOT NULL DEFAULT 'Asia/Colombo',
  currency       char(3) NOT NULL DEFAULT 'LKR',
  settings       jsonb,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  row_version    bigint NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX tenants_tenant_id_key ON tenants (tenant_id);

-- Locations -----------------------------------------------------------------
CREATE TABLE locations (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL,
  code           text NOT NULL,
  name           text NOT NULL,
  address        text,
  phone          text,
  receipt_prefix text NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  row_version    bigint NOT NULL DEFAULT 0
);
-- Indexes and unique constraints lead with tenant_id (ADR-0005).
CREATE UNIQUE INDEX locations_tenant_code_key ON locations (tenant_id, code);
-- A location's receipt prefix is unique within its tenant (acceptance T08).
CREATE UNIQUE INDEX locations_tenant_receipt_prefix_key ON locations (tenant_id, receipt_prefix);
-- Supports the composite, same-tenant foreign keys from terminals/memberships.
ALTER TABLE locations ADD CONSTRAINT locations_tenant_id_id_key UNIQUE (tenant_id, id);

-- Terminals -----------------------------------------------------------------
-- A terminal is always tied to exactly one location, in the same tenant: the
-- NOT NULL location_id plus the composite FK (tenant_id, location_id) →
-- locations (tenant_id, id) make a cross-tenant or dangling location impossible
-- (acceptance T08).
CREATE TABLE terminals (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  location_id uuid NOT NULL,
  kind        terminal_kind NOT NULL,
  code        text NOT NULL,
  name        text NOT NULL,
  status      terminal_status NOT NULL DEFAULT 'pending',
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0,
  CONSTRAINT terminals_location_fk
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);
CREATE UNIQUE INDEX terminals_tenant_code_key ON terminals (tenant_id, code);
CREATE INDEX terminals_tenant_location_idx ON terminals (tenant_id, location_id);

-- Memberships ---------------------------------------------------------------
-- Links a Better Auth staff user to a tenant. The user id references the
-- customer-DB-global "user" table (0004); default_location_id, when set, must
-- be a location in the same tenant (composite FK, nullable).
CREATE TABLE memberships (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL,
  user_id             text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  default_location_id uuid,
  status              membership_status NOT NULL DEFAULT 'pending',
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  row_version         bigint NOT NULL DEFAULT 0,
  CONSTRAINT memberships_default_location_fk
    FOREIGN KEY (tenant_id, default_location_id) REFERENCES locations (tenant_id, id)
);
CREATE UNIQUE INDEX memberships_tenant_user_key ON memberships (tenant_id, user_id);
CREATE INDEX memberships_user_idx ON memberships (user_id);

-- Platform role (Compass staff) ---------------------------------------------
-- Global (no tenant_id, no RLS), like the identity tables. A user listed here
-- may access any tenant's routes without a per-tenant membership (used by the
-- membership gate in apps/api/src/register-routes.ts; cross-tenant roles proper
-- arrive in T09). CRUD for app_<slug> comes from provisioning default privileges.
CREATE TABLE platform_admin (
  user_id    text PRIMARY KEY REFERENCES "user" (id) ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);
