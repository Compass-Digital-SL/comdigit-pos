-- 0012_inventory — expand (T17: inventory ledger, serials/IMEI and warranty)
--
-- An append-only stock ledger (stock_movements) with derived on-hand levels
-- (stock_levels), the tenant oversell policy (inventory_settings), and the full
-- serial/IMEI lifecycle: the serial registry (serials), its append-only history
-- (serial_events) and the sync serial-conflict queue (serial_conflicts; ADR-0007
-- C5). Levels and weighted-average cost are derived from the ledger and never
-- edited; a reversal is a new linked movement (CLAUDE.md: ledgers are
-- append-only).
--
-- Migration number: T17 depends only on T13 (catalogue), so this branch stacks
-- directly on T13 (migrations through 0009). Numbers 0010 (T14 pricing) and 0011
-- (T16 import/export) are RESERVED for the sibling in-review branches to avoid a
-- collision on merge, so T17 takes 0012. Merge order: T13 → T17 (T17 is a sibling
-- of T14/T16 and needs neither).
--
-- Every table carries the standard tenantTable columns and is registered in
-- packages/db/src/schema/inventory.ts, so migrate()/applyTenantPolicies gives each
-- ENABLE + FORCE ROW LEVEL SECURITY, the tenant_isolation policy, the row_version
-- trigger and the per-role grants automatically. The two ledgers
-- (stock_movements, serial_events) are append-only: the app role gets SELECT +
-- INSERT only (no UPDATE/DELETE, ever) — applied from the registry, no grant SQL
-- here. Money is bigint minor units; quantities are numeric(14,3) (ADR-0008).
-- Same-tenant integrity uses composite FKs to (tenant_id, id). Cross-module
-- references (sales, customers, transfers, GRNs, batches) are plain nullable
-- uuids with no FK — those modules are later tasks.

-- Value sets as Postgres enums (the isolation probe reads a valid label).
CREATE TYPE stock_movement_reason AS ENUM (
  'opening', 'sale', 'return', 'adjustment', 'transfer_out', 'transfer_in',
  'grn', 'supplier_return', 'count_variance', 'reversal'
);
CREATE TYPE serial_type AS ENUM ('serial', 'imei');
CREATE TYPE serial_status AS ENUM (
  'in_stock', 'sold', 'returned', 'in_transit', 'rma', 'written_off'
);
CREATE TYPE oversell_policy AS ENUM ('allow', 'warn');
CREATE TYPE serial_conflict_status AS ENUM ('open', 'resolved');
CREATE TYPE serial_conflict_resolution AS ENUM ('swap_serial', 'reverse_one', 'dismissed');

-- Stock ledger (append-only) ------------------------------------------------
-- One signed movement per stock event. The on-hand level is the sum of
-- qty_milli; nothing updates a movement after it is written.
CREATE TABLE stock_movements (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL,
  variant_id      uuid NOT NULL,
  location_id     uuid NOT NULL,
  batch_id        uuid,                 -- T18 (batches); null in T17
  serial_id       uuid,                 -- set for a serialised-unit movement
  qty_milli       numeric(14,3) NOT NULL,
  unit_cost_minor bigint,               -- receipt cost / outbound avg-cost snapshot
  currency        char(3) NOT NULL DEFAULT 'LKR',
  reason          stock_movement_reason NOT NULL,
  ref_type        text,                 -- 'sale' | 'transfer' | 'grn' | 'count' | …
  ref_id          uuid,
  reverses_id     uuid,                 -- the movement this one reverses, if any
  occurred_at     timestamptz NOT NULL DEFAULT now(),
  note            text,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  row_version     bigint NOT NULL DEFAULT 0,
  CONSTRAINT stock_movements_tenant_id_id_key UNIQUE (tenant_id, id),
  -- A zero-quantity movement is meaningless, but a `qty_milli <> 0` CHECK is not
  -- used: the generated isolation probe inserts 0 into a NOT NULL no-default
  -- numeric column, which such a CHECK would reject (same decision as T13's
  -- unit_conversions.factor). Non-zero is a core/service + contract rule instead.
  CONSTRAINT stock_movements_variant_fk
    FOREIGN KEY (tenant_id, variant_id) REFERENCES variants (tenant_id, id),
  CONSTRAINT stock_movements_location_fk
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);
-- Hot path: derive / verify a level, and read a variant's ledger.
CREATE INDEX stock_movements_level_idx
  ON stock_movements (tenant_id, location_id, variant_id);
CREATE INDEX stock_movements_variant_idx
  ON stock_movements (tenant_id, variant_id, occurred_at DESC);
CREATE INDEX stock_movements_serial_idx
  ON stock_movements (tenant_id, serial_id) WHERE serial_id IS NOT NULL;

-- Derived stock levels ------------------------------------------------------
-- The cached on-hand quantity and weighted-average unit cost per variant ×
-- location, maintained in the same transaction as each movement and recomputed
-- nightly. Batch dimension deferred to T18. reorder_point/qty drive low-stock.
CREATE TABLE stock_levels (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL,
  variant_id          uuid NOT NULL,
  location_id         uuid NOT NULL,
  qty_milli           numeric(14,3) NOT NULL DEFAULT 0,
  avg_cost_minor      bigint NOT NULL DEFAULT 0,
  currency            char(3) NOT NULL DEFAULT 'LKR',
  reorder_point_milli numeric(14,3),
  reorder_qty_milli   numeric(14,3),
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  row_version         bigint NOT NULL DEFAULT 0,
  CONSTRAINT stock_levels_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT stock_levels_variant_location_key UNIQUE (tenant_id, variant_id, location_id),
  CONSTRAINT stock_levels_variant_fk
    FOREIGN KEY (tenant_id, variant_id) REFERENCES variants (tenant_id, id),
  CONSTRAINT stock_levels_location_fk
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);
-- p95 ≤ 20 ms for one location's levels at 100k variants: a single-location scan
-- ordered by variant, and a partial index for the low-stock query.
CREATE INDEX stock_levels_location_idx ON stock_levels (tenant_id, location_id, variant_id);
CREATE INDEX stock_levels_low_stock_idx
  ON stock_levels (tenant_id, location_id)
  WHERE reorder_point_milli IS NOT NULL AND qty_milli <= reorder_point_milli;
CREATE INDEX stock_levels_negative_idx
  ON stock_levels (tenant_id, location_id) WHERE qty_milli < 0;

-- Inventory settings (one row per tenant) -----------------------------------
CREATE TABLE inventory_settings (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL,
  oversell_policy oversell_policy NOT NULL DEFAULT 'allow',
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  row_version     bigint NOT NULL DEFAULT 0,
  CONSTRAINT inventory_settings_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT inventory_settings_tenant_key UNIQUE (tenant_id)
);

-- Serials / IMEI registry ---------------------------------------------------
-- One physical serialised unit. serial_no is unique per tenant so the same
-- serial can never be in the registry twice (ADR-0007 C5 online guard).
CREATE TABLE serials (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL,
  variant_id     uuid NOT NULL,
  serial_no      text NOT NULL,
  serial_type    serial_type NOT NULL DEFAULT 'serial',
  status         serial_status NOT NULL DEFAULT 'in_stock',
  location_id    uuid,
  sale_ref_id    uuid,                  -- sales are T23; nullable, no FK
  customer_ref_id uuid,                 -- customers are T31; nullable, no FK
  warranty_start date,
  warranty_end   date,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  row_version    bigint NOT NULL DEFAULT 0,
  CONSTRAINT serials_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT serials_serial_no_key UNIQUE (tenant_id, serial_no),
  CONSTRAINT serials_variant_fk
    FOREIGN KEY (tenant_id, variant_id) REFERENCES variants (tenant_id, id),
  CONSTRAINT serials_location_fk
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);
CREATE INDEX serials_variant_idx ON serials (tenant_id, variant_id);
CREATE INDEX serials_status_idx ON serials (tenant_id, status);

-- Serial history (append-only) ----------------------------------------------
CREATE TABLE serial_events (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  serial_id   uuid NOT NULL,
  from_status serial_status,
  to_status   serial_status NOT NULL,
  location_id uuid,
  ref_type    text,
  ref_id      uuid,
  occurred_at timestamptz NOT NULL DEFAULT now(),
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0,
  CONSTRAINT serial_events_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT serial_events_serial_fk
    FOREIGN KEY (tenant_id, serial_id) REFERENCES serials (tenant_id, id)
);
CREATE INDEX serial_events_serial_idx ON serial_events (tenant_id, serial_id, occurred_at);

-- Serial conflict queue (ADR-0007 C5) ---------------------------------------
CREATE TABLE serial_conflicts (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  serial_id   uuid NOT NULL,
  status      serial_conflict_status NOT NULL DEFAULT 'open',
  resolution  serial_conflict_resolution,
  sale_ref_a  uuid,
  sale_ref_b  uuid,
  detected_at timestamptz NOT NULL DEFAULT now(),
  resolved_at timestamptz,
  resolved_by uuid,
  note        text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0,
  CONSTRAINT serial_conflicts_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT serial_conflicts_serial_fk
    FOREIGN KEY (tenant_id, serial_id) REFERENCES serials (tenant_id, id)
);
CREATE INDEX serial_conflicts_open_idx
  ON serial_conflicts (tenant_id, status) WHERE status = 'open';
