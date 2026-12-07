-- 0006_access_audit — expand (T09: RBAC, manager override and audit log)
--
-- The access-control and audit model (ADR-0009, ADR-0016; MASTER-PLAN §5;
-- security.md "access control", "audit"). Everything here is tenant-scoped and
-- built on the standard tenantTable columns (id, tenant_id, created_at,
-- updated_at, row_version); each table is registered in
-- packages/db/src/schema/access.ts and schema/audit.ts, so migrate() /
-- applyTenantPolicies gives it ENABLE + FORCE ROW LEVEL SECURITY, the
-- tenant_isolation policy, the row_version trigger and the per-role grants
-- automatically — there is deliberately no per-table policy/trigger/grant SQL
-- here.
--
-- audit_log is append-only (registered with appendOnly:true): the app_<slug>
-- role gets SELECT + INSERT only, UPDATE and DELETE are revoked, so a sensitive
-- action can be recorded but never edited or erased (acceptance T09). Tamper
-- evidence is a per-tenant hash chain computed in the app layer (audit.record),
-- linking each row to the previous one by hash and verified by a job.

-- Roles ---------------------------------------------------------------------
-- A tenant's roles: the seven system roles (is_system = true) plus any custom
-- roles. Discount ceilings are ppm of price (CLAUDE.md: rates are ppm integers);
-- max_line_amount_minor is an absolute per-line cap in minor units (reserved for
-- T14, nullable now).
CREATE TABLE roles (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id             uuid NOT NULL,
  key                   text NOT NULL,
  name                  text NOT NULL,
  description           text,
  is_system             boolean NOT NULL DEFAULT false,
  max_line_ppm          integer NOT NULL DEFAULT 0,
  max_order_ppm         integer NOT NULL DEFAULT 0,
  max_line_amount_minor bigint,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  row_version           bigint NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX roles_tenant_key_key ON roles (tenant_id, key);
-- Target for the composite, same-tenant foreign keys from the tables below.
ALTER TABLE roles ADD CONSTRAINT roles_tenant_id_id_key UNIQUE (tenant_id, id);

-- Role permissions ----------------------------------------------------------
-- The permission keys a role grants (one row per key). The catalogue of valid
-- keys lives in @comdigit/modules; the API seeds these rows from it. Keeping the
-- grant as rows (not a JSON blob) lets the permission set be resolved in one
-- indexed SQL query per request (acceptance: ≤ 1 ms p95, cached per request).
CREATE TABLE role_permissions (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  role_id     uuid NOT NULL,
  permission  text NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0,
  CONSTRAINT role_permissions_role_fk
    FOREIGN KEY (tenant_id, role_id) REFERENCES roles (tenant_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX role_permissions_role_perm_key
  ON role_permissions (tenant_id, role_id, permission);
CREATE INDEX role_permissions_tenant_role_idx ON role_permissions (tenant_id, role_id);

-- Role assignments ----------------------------------------------------------
-- A staff user's role within a tenant, optionally scoped to one location.
-- location_id NULL means "all locations"; a specific location_id scopes the
-- grant to that location only (acceptance: location-scoped roles cannot act on
-- other locations). The effective permission set at a request's location is the
-- union of the all-location assignments and the assignments for that location.
CREATE TABLE role_assignments (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  user_id     text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  role_id     uuid NOT NULL,
  location_id uuid,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0,
  CONSTRAINT role_assignments_role_fk
    FOREIGN KEY (tenant_id, role_id) REFERENCES roles (tenant_id, id) ON DELETE CASCADE,
  CONSTRAINT role_assignments_location_fk
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);
-- One row per (user, role, location); NULL location collapses to the nil UUID so
-- a duplicate all-location assignment is rejected (a bare unique index would
-- allow many NULLs).
CREATE UNIQUE INDEX role_assignments_unique_key ON role_assignments (
  tenant_id, user_id, role_id, COALESCE(location_id, '00000000-0000-0000-0000-000000000000'::uuid)
);
CREATE INDEX role_assignments_tenant_user_idx ON role_assignments (tenant_id, user_id);

-- Manager override tokens ---------------------------------------------------
-- A single-use, short-TTL token authorising one restricted action in one
-- context. The token itself is random and returned once; only its SHA-256 hash
-- is stored. It is bound to an action (a permission key) and a context hash, has
-- a hard expiry (60 s), records who requested and who approved it, and is marked
-- consumed exactly once (acceptance: reuse / wrong action / expiry all fail).
CREATE TABLE override_tokens (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL,
  action       text NOT NULL,
  context_hash text NOT NULL,
  token_hash   text NOT NULL,
  requested_by text NOT NULL,
  approved_by  text NOT NULL,
  expires_at   timestamptz NOT NULL,
  consumed_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  row_version  bigint NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX override_tokens_token_hash_key ON override_tokens (tenant_id, token_hash);
CREATE INDEX override_tokens_tenant_expiry_idx ON override_tokens (tenant_id, expires_at);

-- Audit log (append-only) ---------------------------------------------------
-- Every sensitive action, tamper-evident via a per-tenant hash chain. Rows are
-- ordered by row_version (the per-DB monotonic sequence set by the trigger);
-- each row's hash covers its own fields plus the previous row's hash, so any
-- edit or deletion breaks the chain and is caught by the verification job.
-- Append-only grants (SELECT + INSERT only) are applied from the registry.
CREATE TABLE audit_log (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id            uuid NOT NULL,
  action               text NOT NULL,
  entity_type          text,
  entity_id            text,
  actor_user_id        text,
  impersonator_user_id text,
  reason               text,
  before_summary       jsonb,
  after_summary        jsonb,
  ip                   text,
  terminal_id          text,
  occurred_at          timestamptz NOT NULL DEFAULT now(),
  prev_hash            text,
  hash                 text NOT NULL,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  row_version          bigint NOT NULL DEFAULT 0
);
-- Chain order within a tenant; also the index the verification job walks.
CREATE INDEX audit_log_tenant_rowversion_idx ON audit_log (tenant_id, row_version);
CREATE INDEX audit_log_tenant_occurred_idx ON audit_log (tenant_id, occurred_at);
