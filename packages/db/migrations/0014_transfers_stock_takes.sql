-- 0014_transfers_stock_takes — expand (T19: transfers and stock-takes)
--
-- Move stock between locations through an in-transit state, and count stock with a
-- variance approval. Both are append-only at heart: the quantities on hand still
-- derive only from stock_movements (reasons transfer_out/transfer_in/count_variance,
-- added in 0012). These tables are the WORKFLOW state around those movements — the
-- transfer's lifecycle and lines, and the count's freeze snapshot, per-counter
-- tallies and merged lines. No balance is stored here; balances remain the ledger.
--
-- Expand/contract: this migration only ADDs tables, enums and indexes. No existing
-- column changes type and the N-1 API/POS keep working. As with 0012/0013 each
-- table carries the standard tenantTable columns and is registered in
-- packages/db/src/schema/inventory.ts, so migrate()/applyTenantPolicies gives it
-- FORCE ROW LEVEL SECURITY, the tenant_isolation policy, the row_version trigger and
-- the per-role grants automatically — no policy/trigger/grant SQL here.

-- Enums ----------------------------------------------------------------------
CREATE TYPE transfer_status AS ENUM ('draft', 'sent', 'received', 'closed', 'cancelled');
CREATE TYPE stock_count_scope AS ENUM ('full', 'category', 'brand');
CREATE TYPE stock_count_status AS ENUM ('draft', 'counting', 'review', 'approved', 'cancelled');

-- Transfers ------------------------------------------------------------------
-- A transfer dispatches stock from one location to another. draft → sent (out
-- movements + in-transit) → received (full/partial, discrepancy recorded) → closed;
-- a draft may be cancelled. from_location <> to_location. reference is a per-tenant
-- human/document number (final numbering format is T37). UNIQUE (tenant_id, id) backs
-- the same-tenant composite FK from transfer_lines.
CREATE TABLE transfers (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id         uuid NOT NULL,
  reference         text,
  from_location_id  uuid NOT NULL,
  to_location_id    uuid NOT NULL,
  status            transfer_status NOT NULL DEFAULT 'draft',
  note              text,
  sent_at           timestamptz,
  received_at       timestamptz,
  closed_at         timestamptz,
  sent_by           uuid,
  received_by       uuid,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  row_version       bigint NOT NULL DEFAULT 0,
  CONSTRAINT transfers_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT transfers_distinct_locations_chk CHECK (from_location_id <> to_location_id),
  CONSTRAINT transfers_from_fk
    FOREIGN KEY (tenant_id, from_location_id) REFERENCES locations (tenant_id, id),
  CONSTRAINT transfers_to_fk
    FOREIGN KEY (tenant_id, to_location_id) REFERENCES locations (tenant_id, id)
);
CREATE INDEX transfers_tenant_status_idx ON transfers (tenant_id, status);
CREATE INDEX transfers_tenant_from_idx ON transfers (tenant_id, from_location_id);
CREATE INDEX transfers_tenant_to_idx ON transfers (tenant_id, to_location_id);

-- Transfer lines. qty_milli is the dispatched quantity (planned while draft, sent on
-- send); received_qty_milli accumulates as the destination accepts stock. A line's
-- discrepancy is derived (qty − received) and, when the transfer is closed short,
-- carries discrepancy_reason. Serials and batches are carried through on the line and
-- on the resulting movements.
CREATE TABLE transfer_lines (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL,
  transfer_id         uuid NOT NULL,
  variant_id          uuid NOT NULL,
  batch_id            uuid,
  serial_id           uuid,
  qty_milli           numeric(14,3) NOT NULL,
  received_qty_milli  numeric(14,3) NOT NULL DEFAULT 0,
  discrepancy_reason  text,
  note                text,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  row_version         bigint NOT NULL DEFAULT 0,
  -- qty_milli >= 0 (not > 0) keeps the generated isolation probe — which inserts 0
  -- into numeric NOT NULL columns — valid; the contract/service enforce a positive
  -- dispatched quantity.
  CONSTRAINT transfer_lines_qty_chk CHECK (qty_milli >= 0),
  CONSTRAINT transfer_lines_received_chk
    CHECK (received_qty_milli >= 0 AND received_qty_milli <= qty_milli),
  CONSTRAINT transfer_lines_transfer_fk
    FOREIGN KEY (tenant_id, transfer_id) REFERENCES transfers (tenant_id, id),
  CONSTRAINT transfer_lines_variant_fk
    FOREIGN KEY (tenant_id, variant_id) REFERENCES variants (tenant_id, id),
  CONSTRAINT transfer_lines_batch_fk
    FOREIGN KEY (tenant_id, batch_id) REFERENCES batches (tenant_id, id),
  CONSTRAINT transfer_lines_serial_fk
    FOREIGN KEY (tenant_id, serial_id) REFERENCES serials (tenant_id, id)
);
CREATE INDEX transfer_lines_tenant_transfer_idx ON transfer_lines (tenant_id, transfer_id);
CREATE INDEX transfer_lines_tenant_variant_idx ON transfer_lines (tenant_id, variant_id);

-- Stock counts ---------------------------------------------------------------
-- A stock-take at one location, full or scoped by category/brand. The freeze
-- (draft → counting) snapshots the expected level of every in-scope line. Counters
-- tally (stock_count_entries); counted is the merged sum. Approval (review →
-- approved) posts a count_variance movement per non-zero-variance line (audited).
CREATE TABLE stock_counts (
  id            uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id     uuid NOT NULL,
  reference     text,
  location_id   uuid NOT NULL,
  scope         stock_count_scope NOT NULL DEFAULT 'full',
  scope_ref     uuid,
  status        stock_count_status NOT NULL DEFAULT 'draft',
  note          text,
  frozen_at     timestamptz,
  approved_at   timestamptz,
  approved_by   uuid,
  created_at    timestamptz NOT NULL DEFAULT now(),
  updated_at    timestamptz NOT NULL DEFAULT now(),
  row_version   bigint NOT NULL DEFAULT 0,
  CONSTRAINT stock_counts_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT stock_counts_scope_ref_chk
    CHECK ((scope = 'full' AND scope_ref IS NULL) OR (scope <> 'full' AND scope_ref IS NOT NULL)),
  CONSTRAINT stock_counts_location_fk
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);
CREATE INDEX stock_counts_tenant_status_idx ON stock_counts (tenant_id, status);
CREATE INDEX stock_counts_tenant_location_idx ON stock_counts (tenant_id, location_id);

-- One line per counted variant (× batch, when batch-tracked). snapshot_qty_milli is
-- the frozen expected quantity; counted_qty_milli is the merged counter total
-- (maintained in the entry-upsert transaction, like stock_levels). Variance is
-- derived (counted − snapshot) on read.
CREATE TABLE stock_count_lines (
  id                 uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id          uuid NOT NULL,
  count_id           uuid NOT NULL,
  variant_id         uuid NOT NULL,
  batch_id           uuid,
  snapshot_qty_milli numeric(14,3) NOT NULL DEFAULT 0,
  counted_qty_milli  numeric(14,3) NOT NULL DEFAULT 0,
  created_at         timestamptz NOT NULL DEFAULT now(),
  updated_at         timestamptz NOT NULL DEFAULT now(),
  row_version        bigint NOT NULL DEFAULT 0,
  CONSTRAINT stock_count_lines_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT stock_count_lines_count_fk
    FOREIGN KEY (tenant_id, count_id) REFERENCES stock_counts (tenant_id, id),
  CONSTRAINT stock_count_lines_variant_fk
    FOREIGN KEY (tenant_id, variant_id) REFERENCES variants (tenant_id, id)
);
-- One line per (count, variant, batch) — NULL batch is a distinct line (coalesced key).
CREATE UNIQUE INDEX stock_count_lines_key
  ON stock_count_lines (tenant_id, count_id, variant_id, coalesce(batch_id, '00000000-0000-0000-0000-000000000000'::uuid));

-- Per-counter tallies, so multiple counters merge into a line without clobbering each
-- other's work. Each counter owns one row per line; counted on the line is the sum of
-- all counters' tallies. A counter re-submitting replaces their own tally (upsert).
CREATE TABLE stock_count_entries (
  id              uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id       uuid NOT NULL,
  count_id        uuid NOT NULL,
  variant_id      uuid NOT NULL,
  batch_id        uuid,
  counter_user_id uuid NOT NULL,
  qty_milli       numeric(14,3) NOT NULL DEFAULT 0,
  created_at      timestamptz NOT NULL DEFAULT now(),
  updated_at      timestamptz NOT NULL DEFAULT now(),
  row_version     bigint NOT NULL DEFAULT 0,
  CONSTRAINT stock_count_entries_qty_chk CHECK (qty_milli >= 0),
  CONSTRAINT stock_count_entries_count_fk
    FOREIGN KEY (tenant_id, count_id) REFERENCES stock_counts (tenant_id, id)
);
CREATE UNIQUE INDEX stock_count_entries_key
  ON stock_count_entries (tenant_id, count_id, variant_id, coalesce(batch_id, '00000000-0000-0000-0000-000000000000'::uuid), counter_user_id);
CREATE INDEX stock_count_entries_tenant_count_idx ON stock_count_entries (tenant_id, count_id);
