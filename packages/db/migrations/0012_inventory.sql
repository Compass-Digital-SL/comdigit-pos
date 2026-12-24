-- 0012_inventory — expand (T17: inventory ledger, serials/IMEI and warranty)
--
-- An append-only stock ledger (stock_movements) with derived levels
-- (stock_levels) and weighted-average cost (variant_costs) maintained in the
-- same transaction, reorder points, the serial/IMEI lifecycle (serials) and the
-- offline serial double-sale conflict queue (serial_conflicts, sync-protocol
-- C5). data-model.md "inventory" / "ledgers and balances"; ADR-0007/0008.
--
-- Every table carries the standard tenantTable columns (id, tenant_id,
-- created_at, updated_at, row_version) and is registered in
-- packages/db/src/schema/inventory.ts, so migrate()/applyTenantPolicies gives
-- each one ENABLE + FORCE ROW LEVEL SECURITY, the tenant_isolation policy, the
-- row_version trigger and the per-role grants automatically — there is
-- deliberately no per-table policy/trigger/grant SQL here. stock_movements is
-- registered { appendOnly: true }, so the app role gets INSERT + SELECT only;
-- UPDATE and DELETE are revoked (acceptance: movements cannot be mutated).
--
-- Same-tenant integrity uses composite foreign keys to (tenant_id, id) against
-- variants and locations (each already carries a UNIQUE (tenant_id, id)). Batch
-- tracking (T18) is not built: stock_movements.batch_id is nullable with no FK
-- yet, so T18 can add batches and the FK without rewriting this table.

-- Value sets as Postgres enums (the isolation probe reads a valid label).
CREATE TYPE movement_reason AS ENUM (
  'opening', 'sale', 'return', 'adjustment', 'transfer_out', 'transfer_in',
  'grn', 'supplier_return', 'count_variance', 'reversal'
);
CREATE TYPE serial_type AS ENUM ('serial', 'imei');
CREATE TYPE serial_status AS ENUM (
  'in_stock', 'sold', 'returned', 'in_transit', 'rma', 'written_off'
);
CREATE TYPE serial_conflict_status AS ENUM ('open', 'resolved');

-- Serials -------------------------------------------------------------------
-- Created before stock_movements so a movement's serial_id FK can reference it.
-- A serial/IMEI is unique per tenant. sale_id / customer_id / customer_name are
-- a denormalised snapshot captured at sale time (sales are T23, customers T31),
-- so warranty lookup works before those modules exist; they carry no FK.
CREATE TABLE serials (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL,
  variant_id     uuid NOT NULL,
  serial         text NOT NULL,
  serial_type    serial_type NOT NULL DEFAULT 'serial',
  status         serial_status NOT NULL DEFAULT 'in_stock',
  location_id    uuid,
  sale_id        uuid,
  customer_id    uuid,
  customer_name  text,
  sold_at        timestamptz,
  warranty_start date,
  warranty_end   date,
  note           text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  row_version    bigint NOT NULL DEFAULT 0,
  CONSTRAINT serials_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT serials_variant_fk
    FOREIGN KEY (tenant_id, variant_id) REFERENCES variants (tenant_id, id),
  CONSTRAINT serials_location_fk
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);
-- A serial/IMEI resolves to exactly one unit within the tenant. This is also the
-- online guard that a serial cannot be sold twice (acceptance): the sell path
-- is a conditional UPDATE on status, serialised per row.
CREATE UNIQUE INDEX serials_tenant_serial_key ON serials (tenant_id, serial);
CREATE INDEX serials_tenant_variant_status_idx ON serials (tenant_id, variant_id, status);

-- Stock movements (append-only ledger) --------------------------------------
-- qty_milli is a signed numeric(14,3) (a sale is negative). unit_cost_minor is
-- the receipt cost on a receipt and the weighted-average snapshot on a sale (for
-- margin). No DB CHECK on qty_milli: the generated isolation probe inserts 0 into
-- NOT NULL no-default numeric columns, which a non-zero CHECK would reject.
CREATE TABLE stock_movements (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL,
  variant_id      uuid NOT NULL,
  location_id     uuid NOT NULL,
  batch_id        uuid,
  serial_id       uuid,
  qty_milli       numeric(14,3) NOT NULL,
  unit_cost_minor bigint,
  currency        char(3) NOT NULL DEFAULT 'LKR',
  reason          movement_reason NOT NULL,
  ref_type        text,
  ref_id          uuid,
  note            text,
  occurred_at     timestamptz NOT NULL DEFAULT now(),
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  row_version     bigint NOT NULL DEFAULT 0,
  CONSTRAINT stock_movements_variant_fk
    FOREIGN KEY (tenant_id, variant_id) REFERENCES variants (tenant_id, id),
  CONSTRAINT stock_movements_location_fk
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id),
  CONSTRAINT stock_movements_serial_fk
    FOREIGN KEY (tenant_id, serial_id) REFERENCES serials (tenant_id, id)
);
CREATE INDEX stock_movements_tenant_variant_loc_idx
  ON stock_movements (tenant_id, variant_id, location_id);
CREATE INDEX stock_movements_tenant_serial_idx ON stock_movements (tenant_id, serial_id);
CREATE INDEX stock_movements_tenant_occurred_idx ON stock_movements (tenant_id, occurred_at);

-- Stock levels (derived) ----------------------------------------------------
-- Maintained by recordMovements() in the same transaction as the movement, via
-- INSERT ... ON CONFLICT DO UPDATE (the row lock serialises concurrent sales of
-- one variant, so no update is lost — acceptance). The unique key is also the
-- index that serves the single-location level query (≤ 20 ms p95 at 100k
-- variants — acceptance): a point lookup on (tenant_id, variant_id, location_id).
CREATE TABLE stock_levels (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  variant_id  uuid NOT NULL,
  location_id uuid NOT NULL,
  qty_milli   numeric(14,3) NOT NULL DEFAULT 0,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0,
  CONSTRAINT stock_levels_variant_fk
    FOREIGN KEY (tenant_id, variant_id) REFERENCES variants (tenant_id, id),
  CONSTRAINT stock_levels_location_fk
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);
CREATE UNIQUE INDEX stock_levels_tenant_variant_loc_key
  ON stock_levels (tenant_id, variant_id, location_id);
-- Negative-stock report: partial index over oversold rows only.
CREATE INDEX stock_levels_tenant_negative_idx
  ON stock_levels (tenant_id) WHERE qty_milli < 0;

-- Variant costs (weighted average) ------------------------------------------
CREATE TABLE variant_costs (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL,
  variant_id         uuid NOT NULL,
  location_id        uuid NOT NULL,
  avg_cost_minor     bigint NOT NULL DEFAULT 0,
  currency           char(3) NOT NULL DEFAULT 'LKR',
  on_hand_qty_milli  numeric(14,3) NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  row_version        bigint NOT NULL DEFAULT 0,
  CONSTRAINT variant_costs_avg_cost_chk CHECK (avg_cost_minor >= 0),
  CONSTRAINT variant_costs_variant_fk
    FOREIGN KEY (tenant_id, variant_id) REFERENCES variants (tenant_id, id),
  CONSTRAINT variant_costs_location_fk
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);
CREATE UNIQUE INDEX variant_costs_tenant_variant_loc_key
  ON variant_costs (tenant_id, variant_id, location_id);

-- Reorder points ------------------------------------------------------------
CREATE TABLE reorder_points (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL,
  variant_id          uuid NOT NULL,
  location_id         uuid NOT NULL,
  reorder_point_milli numeric(14,3) NOT NULL DEFAULT 0,
  reorder_qty_milli   numeric(14,3) NOT NULL DEFAULT 0,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  row_version         bigint NOT NULL DEFAULT 0,
  CONSTRAINT reorder_points_variant_fk
    FOREIGN KEY (tenant_id, variant_id) REFERENCES variants (tenant_id, id),
  CONSTRAINT reorder_points_location_fk
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);
CREATE UNIQUE INDEX reorder_points_tenant_variant_loc_key
  ON reorder_points (tenant_id, variant_id, location_id);

-- Serial conflict queue (sync C5) -------------------------------------------
-- A serial sold twice offline: both sales stand; a conflict is queued for a
-- manager to resolve (swap serial, reverse one). serial_id is nullable (the
-- serial text identifies the unit; the row may predate linking).
CREATE TABLE serial_conflicts (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  serial      text NOT NULL,
  serial_id   uuid,
  reason      text NOT NULL,
  status      serial_conflict_status NOT NULL DEFAULT 'open',
  details     jsonb NOT NULL DEFAULT '{}'::jsonb,
  resolution  text,
  resolved_by uuid,
  resolved_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0,
  CONSTRAINT serial_conflicts_serial_fk
    FOREIGN KEY (tenant_id, serial_id) REFERENCES serials (tenant_id, id)
);
CREATE INDEX serial_conflicts_tenant_status_idx ON serial_conflicts (tenant_id, status);
