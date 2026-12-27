-- 0014_sync — expand (T20: sync server and device enrolment)
--
-- The server side of the normative sync protocol (docs/architecture/sync-protocol.md):
-- device enrolment credentials, the idempotent command ledger with its dedup keys,
-- sequence-gap incidents, quarantine, terminal health and the resync epoch.
--
-- Expand/contract: this migration only adds new types, tables and one additive
-- UNIQUE constraint on the existing terminals table. No existing column changes
-- type and the N-1 API/POS keep working (they never touch these tables). As with
-- 0012/0013, each table carries the standard tenantTable columns and is registered
-- in packages/db/src/schema/sync.ts, so migrate()/applyTenantPolicies gives it
-- FORCE ROW LEVEL SECURITY, the tenant_isolation policy, the row_version trigger
-- and the per-role grants automatically — no policy/trigger/grant SQL here.

-- Enum value sets (mirrored in schema/sync.ts) -------------------------------
CREATE TYPE pairing_code_status AS ENUM ('pending', 'consumed', 'expired');
CREATE TYPE device_credential_status AS ENUM ('active', 'revoked');
CREATE TYPE sync_command_status AS ENUM ('held', 'applied', 'quarantined');
CREATE TYPE sequence_gap_status AS ENUM ('open', 'healed', 'applied');
CREATE TYPE quarantine_status AS ENUM ('open', 'replayed', 'voided');

-- Composite same-tenant FK target on terminals (0005 created only the location
-- one). Additive: the PK already guarantees id is unique, so (tenant_id, id)
-- validates against existing rows with no change to the N-1 clients.
ALTER TABLE terminals ADD CONSTRAINT terminals_tenant_id_id_key UNIQUE (tenant_id, id);

-- Pairing codes --------------------------------------------------------------
-- 8-char code, 10-min TTL (§2.1), stored hashed. Looked up by hash within the
-- resolved tenant and consumed atomically at enrolment.
CREATE TABLE pairing_codes (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL,
  terminal_id         uuid NOT NULL,
  code_hash           text NOT NULL,
  status              pairing_code_status NOT NULL DEFAULT 'pending',
  expires_at          timestamptz NOT NULL,
  consumed_at         timestamptz,
  created_by_user_id  text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  row_version         bigint NOT NULL DEFAULT 0,
  CONSTRAINT pairing_codes_terminal_fk
    FOREIGN KEY (tenant_id, terminal_id) REFERENCES terminals (tenant_id, id)
);
CREATE UNIQUE INDEX pairing_codes_tenant_hash_key ON pairing_codes (tenant_id, code_hash);
CREATE INDEX pairing_codes_tenant_terminal_idx ON pairing_codes (tenant_id, terminal_id);

-- Device credentials ---------------------------------------------------------
-- One per terminal. The rotating refresh token is stored hashed; the 15-min
-- access token is a signed JWT and is never stored (§2.2).
CREATE TABLE device_credentials (
  id                         uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id                  uuid NOT NULL,
  terminal_id                uuid NOT NULL,
  public_key                 text NOT NULL,
  refresh_token_hash         text NOT NULL,
  refresh_token_expires_at   timestamptz NOT NULL,
  rotated_at                 timestamptz,
  last_seen_at               timestamptz,
  status                     device_credential_status NOT NULL DEFAULT 'active',
  revoked_at                 timestamptz,
  revoked_by_user_id         text,
  wipe_acked_at              timestamptz,
  protocol_version           integer NOT NULL DEFAULT 1,
  created_at                 timestamptz NOT NULL DEFAULT now(),
  updated_at                 timestamptz NOT NULL DEFAULT now(),
  row_version                bigint NOT NULL DEFAULT 0,
  CONSTRAINT device_credentials_tenant_terminal_key UNIQUE (tenant_id, terminal_id),
  CONSTRAINT device_credentials_terminal_fk
    FOREIGN KEY (tenant_id, terminal_id) REFERENCES terminals (tenant_id, id)
);

-- Command ledger (idempotent) ------------------------------------------------
-- Every pushed command stored once; replay returns the stored result (C2).
-- Dedup also by sale_id and (terminal_id, receipt_no). (terminal_id, terminal_seq)
-- is unique and drives ordered processing + gap detection.
CREATE TABLE sync_commands (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL,
  terminal_id     uuid NOT NULL,
  command_id      uuid NOT NULL,
  terminal_seq    bigint NOT NULL,
  type            text NOT NULL,
  occurred_at     timestamptz NOT NULL,
  received_at     timestamptz NOT NULL DEFAULT now(),
  payload         jsonb NOT NULL DEFAULT '{}'::jsonb,
  status          sync_command_status NOT NULL,
  server_ref      text,
  sale_id         uuid,
  receipt_no      text,
  flags           jsonb NOT NULL DEFAULT '[]'::jsonb,
  resync_epoch    integer NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  row_version     bigint NOT NULL DEFAULT 0,
  CONSTRAINT sync_commands_tenant_command_key UNIQUE (tenant_id, command_id),
  CONSTRAINT sync_commands_tenant_terminal_seq_key UNIQUE (tenant_id, terminal_id, terminal_seq),
  CONSTRAINT sync_commands_terminal_fk
    FOREIGN KEY (tenant_id, terminal_id) REFERENCES terminals (tenant_id, id)
);
-- Secondary dedup keys: enforced only where present (partial unique indexes).
CREATE UNIQUE INDEX sync_commands_tenant_sale_key
  ON sync_commands (tenant_id, sale_id) WHERE sale_id IS NOT NULL;
CREATE UNIQUE INDEX sync_commands_tenant_terminal_receipt_key
  ON sync_commands (tenant_id, terminal_id, receipt_no) WHERE receipt_no IS NOT NULL;
-- Held-command scan for the gap sweeper.
CREATE INDEX sync_commands_tenant_status_idx ON sync_commands (tenant_id, status, received_at);

-- Sequence gaps --------------------------------------------------------------
CREATE TABLE sequence_gaps (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL,
  terminal_id        uuid NOT NULL,
  expected_seq       bigint NOT NULL,
  held_from_seq      bigint NOT NULL,
  status             sequence_gap_status NOT NULL DEFAULT 'open',
  window_expires_at  timestamptz NOT NULL,
  resolved_at        timestamptz,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  row_version        bigint NOT NULL DEFAULT 0,
  CONSTRAINT sequence_gaps_tenant_terminal_expected_key UNIQUE (tenant_id, terminal_id, expected_seq),
  CONSTRAINT sequence_gaps_terminal_fk
    FOREIGN KEY (tenant_id, terminal_id) REFERENCES terminals (tenant_id, id)
);
CREATE INDEX sequence_gaps_tenant_status_idx ON sequence_gaps (tenant_id, status, window_expires_at);

-- Quarantine -----------------------------------------------------------------
CREATE TABLE sync_quarantine (
  id                    uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id             uuid NOT NULL,
  terminal_id           uuid NOT NULL,
  command_id            uuid NOT NULL,
  type                  text NOT NULL,
  terminal_seq          bigint NOT NULL,
  occurred_at           timestamptz NOT NULL,
  payload               jsonb NOT NULL DEFAULT '{}'::jsonb,
  reason                text NOT NULL,
  status                quarantine_status NOT NULL DEFAULT 'open',
  resolution            text,
  void_reason           text,
  resolved_by_user_id   text,
  resolved_at           timestamptz,
  created_at            timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  row_version           bigint NOT NULL DEFAULT 0,
  CONSTRAINT sync_quarantine_tenant_command_key UNIQUE (tenant_id, command_id),
  CONSTRAINT sync_quarantine_terminal_fk
    FOREIGN KEY (tenant_id, terminal_id) REFERENCES terminals (tenant_id, id)
);
CREATE INDEX sync_quarantine_tenant_status_idx ON sync_quarantine (tenant_id, status, created_at);

-- Terminal health (append-only) ----------------------------------------------
CREATE TABLE terminal_health (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id            uuid NOT NULL,
  terminal_id          uuid NOT NULL,
  reported_at          timestamptz NOT NULL DEFAULT now(),
  app_version          text,
  protocol_version     integer,
  unsynced_count       integer,
  oldest_unsynced_at   timestamptz,
  clock_offset_ms      integer,
  last_self_check_at   timestamptz,
  storage_free_bytes   bigint,
  details              jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  row_version          bigint NOT NULL DEFAULT 0,
  CONSTRAINT terminal_health_terminal_fk
    FOREIGN KEY (tenant_id, terminal_id) REFERENCES terminals (tenant_id, id)
);
CREATE INDEX terminal_health_tenant_terminal_idx
  ON terminal_health (tenant_id, terminal_id, reported_at);

-- Resync epochs (append-only) ------------------------------------------------
-- Current epoch = max(epoch) per tenant. Raised after a server restore (§7).
CREATE TABLE resync_epochs (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL,
  epoch              integer NOT NULL,
  raised_by_user_id  text,
  reason             text,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  row_version        bigint NOT NULL DEFAULT 0,
  CONSTRAINT resync_epochs_tenant_epoch_key UNIQUE (tenant_id, epoch)
);
