-- 0017_shifts_cash — expand (T25: shifts, cash and card reconciliation)
--
-- A cashier shift on one terminal, its append-only cash ledger, the blind
-- denomination count, and the end-of-day match of card tenders against the bank
-- machine's settlement report (ADR-0011 §4; sync-protocol §5 `shift.*`, C12).
--
-- Expand/contract: new types and tables, plus NULLABLE `shift_id` columns on
-- `sales` and `sale_returns`. An N-1 terminal sends no shift id; its sales are
-- linked to the terminal's open shift when there is one, else stay NULL.
--
-- `shift_id` on the ledger, sales and returns is deliberately not a foreign key:
-- a sale must never be refused because its `shift.open` is still in quarantine
-- (sync-protocol C13). The link resolves once that command is replayed.
--
-- Tables are registered in packages/db/src/schema/shifts.ts, so migrate() adds
-- FORCE ROW LEVEL SECURITY, the tenant policy, row_version and the grants.

CREATE TYPE shift_status AS ENUM ('open', 'closed');
CREATE TYPE cash_movement_kind AS ENUM
  ('float', 'sale', 'change', 'paid_in', 'paid_out', 'refund', 'no_sale');
CREATE TYPE card_settlement_source AS ENUM ('manual', 'import');
CREATE TYPE card_match_status AS ENUM
  ('matched', 'unmatched_pos', 'unmatched_bank', 'uncertain');
CREATE TYPE card_match_resolution AS ENUM ('approved', 'voided', 'explained');

-- Shifts --------------------------------------------------------------------------
CREATE TABLE shifts (
  id                     uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id              uuid NOT NULL,
  terminal_id            uuid NOT NULL,
  location_id            uuid NOT NULL,
  business_date          date NOT NULL,
  status                 shift_status NOT NULL DEFAULT 'open',
  currency               char(3) NOT NULL DEFAULT 'LKR',
  float_minor            bigint NOT NULL,
  opened_at              timestamptz NOT NULL,
  opened_by              text NOT NULL,
  open_command_id        uuid,
  closed_at              timestamptz,
  closed_by              text,
  close_authorised_by    text,
  close_command_id       uuid,
  expected_minor         bigint,
  counted_minor          bigint,
  variance_minor         bigint,
  variance_flagged       boolean NOT NULL DEFAULT false,
  -- The Z report, frozen at close.
  z_report               jsonb,
  flags                  jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  row_version            bigint NOT NULL DEFAULT 0,
  CONSTRAINT shifts_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT shifts_terminal_fk
    FOREIGN KEY (tenant_id, terminal_id) REFERENCES terminals (tenant_id, id),
  CONSTRAINT shifts_location_fk
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id),
  CONSTRAINT shifts_float_check CHECK (float_minor >= 0),
  CONSTRAINT shifts_closed_check CHECK (
    status = 'open' OR (
      closed_at IS NOT NULL AND expected_minor IS NOT NULL AND counted_minor IS NOT NULL
      AND variance_minor = counted_minor - expected_minor AND z_report IS NOT NULL
    )
  )
);
-- One open shift per terminal.
CREATE UNIQUE INDEX shifts_tenant_terminal_open_key
  ON shifts (tenant_id, terminal_id) WHERE status = 'open';
CREATE INDEX shifts_tenant_opened_idx ON shifts (tenant_id, opened_at DESC);
CREATE INDEX shifts_tenant_terminal_idx ON shifts (tenant_id, terminal_id, opened_at DESC);

-- A closed shift and its Z report never change; nothing deletes a shift.
CREATE FUNCTION forbid_closed_shift_change() RETURNS trigger
  LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP = 'DELETE' OR OLD.status = 'closed' THEN
    RAISE EXCEPTION 'shift % is immutable', OLD.id USING ERRCODE = 'restrict_violation';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER shifts_immutable_when_closed
  BEFORE UPDATE OR DELETE ON shifts
  FOR EACH ROW EXECUTE FUNCTION forbid_closed_shift_change();

-- Cash ledger (append-only). Expected drawer cash = sum(amount_minor) ------------
CREATE TABLE cash_movements (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL,
  -- NULL only for a sale or refund from a terminal with no shift (N-1 client).
  shift_id        uuid,
  terminal_id     uuid NOT NULL,
  location_id     uuid NOT NULL,
  business_date   date NOT NULL,
  kind            cash_movement_kind NOT NULL,
  -- Signed: into the drawer is positive.
  amount_minor    bigint NOT NULL,
  currency        char(3) NOT NULL DEFAULT 'LKR',
  reason          text,
  actor_id        text,
  authorised_by   text,
  sale_id         uuid,
  return_id       uuid,
  command_id      uuid NOT NULL,
  occurred_at     timestamptz NOT NULL,
  -- False when neither the actor nor the approver held the permission.
  authorised      boolean NOT NULL DEFAULT true,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  row_version     bigint NOT NULL DEFAULT 0,
  CONSTRAINT cash_movements_terminal_fk
    FOREIGN KEY (tenant_id, terminal_id) REFERENCES terminals (tenant_id, id),
  CONSTRAINT cash_movements_location_fk
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id),
  CONSTRAINT cash_movements_sign_check CHECK (
    CASE
      WHEN kind IN ('float', 'sale', 'paid_in') THEN amount_minor >= 0
      WHEN kind IN ('change', 'paid_out', 'refund') THEN amount_minor <= 0
      ELSE amount_minor = 0
    END
  )
);
-- One command posts each kind at most once: a replay cannot double the cash.
CREATE UNIQUE INDEX cash_movements_tenant_command_kind_key
  ON cash_movements (tenant_id, command_id, kind);
CREATE INDEX cash_movements_tenant_shift_idx ON cash_movements (tenant_id, shift_id);
CREATE INDEX cash_movements_tenant_kind_idx
  ON cash_movements (tenant_id, kind, occurred_at DESC);

-- The blind count, one row per denomination (append-only) ------------------------
CREATE TABLE shift_counts (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL,
  shift_id            uuid NOT NULL,
  denomination_minor  bigint NOT NULL CHECK (denomination_minor > 0),
  quantity            integer NOT NULL CHECK (quantity >= 0),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  row_version         bigint NOT NULL DEFAULT 0,
  CONSTRAINT shift_counts_shift_fk
    FOREIGN KEY (tenant_id, shift_id) REFERENCES shifts (tenant_id, id),
  CONSTRAINT shift_counts_denomination_key UNIQUE (tenant_id, shift_id, denomination_minor)
);

-- The bank machine's settlement report for a shift (append-only) -----------------
CREATE TABLE card_settlements (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id         uuid NOT NULL,
  shift_id          uuid NOT NULL,
  source            card_settlement_source NOT NULL,
  reference         text,
  currency          char(3) NOT NULL DEFAULT 'LKR',
  -- The total printed on the report, as entered; compared with the line total.
  reported_minor    bigint NOT NULL,
  bank_total_minor  bigint NOT NULL,
  pos_total_minor   bigint NOT NULL,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  row_version       bigint NOT NULL DEFAULT 0,
  CONSTRAINT card_settlements_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT card_settlements_shift_key UNIQUE (tenant_id, shift_id),
  CONSTRAINT card_settlements_shift_fk
    FOREIGN KEY (tenant_id, shift_id) REFERENCES shifts (tenant_id, id)
);

-- One row per matched pair, unmatched transaction or uncertain tender. No card
-- data: approval code and last 4 digits only (ADR-0011).
CREATE TABLE card_settlement_items (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id            uuid NOT NULL,
  settlement_id        uuid NOT NULL,
  shift_id             uuid NOT NULL,
  location_id          uuid NOT NULL,
  status               card_match_status NOT NULL,
  -- The POS side: a card tender of a sale, or a card refund of a return.
  card_tender_id       uuid,
  refund_tender_id     uuid,
  pos_amount_minor     bigint,
  bank_amount_minor    bigint,
  approval_code        text,
  last4                char(4),
  resolution           card_match_resolution,
  resolution_note      text,
  resolved_by_user_id  text,
  resolved_at          timestamptz,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  row_version          bigint NOT NULL DEFAULT 0,
  CONSTRAINT card_settlement_items_settlement_fk
    FOREIGN KEY (tenant_id, settlement_id) REFERENCES card_settlements (tenant_id, id),
  CONSTRAINT card_settlement_items_shift_fk
    FOREIGN KEY (tenant_id, shift_id) REFERENCES shifts (tenant_id, id)
);
CREATE INDEX card_settlement_items_tenant_shift_idx
  ON card_settlement_items (tenant_id, shift_id);
-- The open review queue.
CREATE INDEX card_settlement_items_tenant_open_idx
  ON card_settlement_items (tenant_id, created_at DESC)
  WHERE status <> 'matched' AND resolution IS NULL;

-- Link sales and returns to the shift they were rung up in -----------------------
ALTER TABLE sales ADD COLUMN shift_id uuid;
ALTER TABLE sale_returns ADD COLUMN shift_id uuid;
CREATE INDEX sales_tenant_shift_idx ON sales (tenant_id, shift_id);
CREATE INDEX sale_returns_tenant_shift_idx ON sale_returns (tenant_id, shift_id);
