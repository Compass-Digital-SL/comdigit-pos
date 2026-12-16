-- 0008_user_management — expand (T12: user management and platform tools)
--
-- Admin-facing staff management (ADR-0009; MASTER-PLAN §5): email invitations,
-- per-user POS PIN material, and the support-impersonation consent/session
-- model (security.md "support impersonation": consent, time-boxed, banner,
-- audited). Role, assignment and audit tables already exist (0006); this
-- migration adds only the new surfaces.
--
-- Every table carries the standard tenantTable columns (id, tenant_id,
-- created_at, updated_at, row_version) and is registered in
-- packages/db/src/schema/user-management.ts, so migrate()/applyTenantPolicies
-- gives each one ENABLE + FORCE ROW LEVEL SECURITY, the tenant_isolation policy,
-- the row_version trigger and the per-role grants automatically — there is
-- deliberately no per-table policy/trigger/grant SQL here. Status columns use a
-- text + CHECK constraint (not a Postgres enum) to keep the expand minimal.

-- Invitations ---------------------------------------------------------------
-- A pending email invitation to join the tenant with a given role and location
-- scope. The invite link carries a random token; only its SHA-256 hash is
-- stored. An invitation is the only way a new staff user signs up (acceptance:
-- sign-up only through the invite link) and it expires after 7 days. location_ids
-- is a JSON array of location uuids to scope the role to; NULL / empty means all
-- locations. The value set is validated in the service against the tenant's
-- locations (no DB FK on a JSON column).
CREATE TABLE invitations (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL,
  email           text NOT NULL,
  name            text,
  role_id         uuid NOT NULL,
  location_ids    jsonb,
  invited_by      text NOT NULL,
  token_hash      text NOT NULL,
  status          text NOT NULL DEFAULT 'pending'
                    CHECK (status IN ('pending', 'accepted', 'cancelled')),
  expires_at      timestamptz NOT NULL,
  accepted_at     timestamptz,
  accepted_user_id text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  row_version     bigint NOT NULL DEFAULT 0,
  CONSTRAINT invitations_role_fk
    FOREIGN KEY (tenant_id, role_id) REFERENCES roles (tenant_id, id) ON DELETE CASCADE
);
CREATE UNIQUE INDEX invitations_token_hash_key ON invitations (tenant_id, token_hash);
-- At most one pending invite per email per tenant (re-inviting cancels first).
CREATE UNIQUE INDEX invitations_pending_email_key
  ON invitations (tenant_id, lower(email)) WHERE status = 'pending';
CREATE INDEX invitations_tenant_status_idx ON invitations (tenant_id, status);

-- User POS PINs -------------------------------------------------------------
-- The server-side record of a user's POS PIN (ADR-0009 "cashier PIN"). The PIN
-- itself is never stored in clear; `pin_hash` holds an argon2id hash. The PIN is
-- distributed to and salted per device at sync time (T20) — this row is the
-- source of truth the terminal pulls. Deactivating a user sets status='revoked'
-- here, which the terminal picks up at its next sync and wipes locally.
CREATE TABLE user_pins (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  user_id     text NOT NULL REFERENCES "user" (id) ON DELETE CASCADE,
  pin_hash    text NOT NULL,
  status      text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'revoked')),
  set_by      text,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX user_pins_tenant_user_key ON user_pins (tenant_id, user_id);

-- Impersonation consent grants ----------------------------------------------
-- A tenant owner/admin's time-boxed consent for Compass platform staff to
-- impersonate within the tenant (security.md). A grant has a hard expiry
-- (service enforces ≤ 4 h) and can be revoked early; no session may start
-- without an active grant (acceptance: impersonation without consent is
-- impossible).
CREATE TABLE impersonation_grants (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  granted_by  text NOT NULL,
  reason      text,
  expires_at  timestamptz NOT NULL,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0
);
ALTER TABLE impersonation_grants ADD CONSTRAINT impersonation_grants_tenant_id_id_key
  UNIQUE (tenant_id, id);
CREATE INDEX impersonation_grants_tenant_expiry_idx ON impersonation_grants (tenant_id, expires_at);

-- Impersonation sessions ----------------------------------------------------
-- A platform-staff session started against an active grant. The session token
-- is random and returned once; only its SHA-256 hash is stored. It names the
-- impersonator (platform_user_id) and the tenant user acted as (target_user_id),
-- expires no later than the grant, and can be ended early. While a session is
-- active its token (sent per request) makes the request act as the target user
-- with the impersonator recorded on every audit row (acceptance: both identities
-- in the audit log; the session auto-expires).
CREATE TABLE impersonation_sessions (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id        uuid NOT NULL,
  grant_id         uuid NOT NULL,
  platform_user_id text NOT NULL,
  target_user_id   text NOT NULL,
  token_hash       text NOT NULL,
  expires_at       timestamptz NOT NULL,
  ended_at         timestamptz,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  row_version      bigint NOT NULL DEFAULT 0,
  CONSTRAINT impersonation_sessions_grant_fk
    FOREIGN KEY (tenant_id, grant_id) REFERENCES impersonation_grants (tenant_id, id)
    ON DELETE CASCADE
);
CREATE UNIQUE INDEX impersonation_sessions_token_hash_key
  ON impersonation_sessions (tenant_id, token_hash);
CREATE INDEX impersonation_sessions_tenant_expiry_idx
  ON impersonation_sessions (tenant_id, expires_at);
