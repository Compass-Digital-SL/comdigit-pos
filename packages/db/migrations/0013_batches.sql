-- 0013_batches — expand (T18: batches, expiry, FEFO and recall)
--
-- Batch-level stock for pharmacy and cosmetics: a batch (lot) of a variant with
-- its expiry/manufacture dates, an optional per-batch MRP override (PH-2) and a
-- supplier reference. Batch on-hand is DERIVED from stock_movements that carry a
-- batch_id (ledgers are the truth; balances derive — data-model.md), so there is
-- no batch_levels table. The near-expiry alert idempotency ledger
-- (batch_expiry_alerts) records one row per batch per threshold. regulatory.md
-- PH-4/PH-5/PH-8; sync-protocol C6.
--
-- Expand/contract: this migration only adds tables and one new FK on the existing
-- nullable stock_movements.batch_id (every current movement has batch_id NULL, so
-- the constraint validates against zero rows). No existing column changes type and
-- the N-1 API/POS keep working (they simply never set batch_id). As with 0012,
-- each table carries the standard tenantTable columns and is registered in
-- packages/db/src/schema/inventory.ts, so migrate()/applyTenantPolicies gives it
-- FORCE ROW LEVEL SECURITY, the tenant_isolation policy, the row_version trigger
-- and the per-role grants automatically — no policy/trigger/grant SQL here.

-- Batches --------------------------------------------------------------------
-- UNIQUE (tenant_id, id) because stock_movements and batch_expiry_alerts
-- reference it by the composite same-tenant key. A lot number is unique per
-- variant within the tenant. expiry_date is nullable: not every batch expires
-- (cosmetics may carry a lot with no expiry); FEFO draws no-expiry stock last.
CREATE TABLE batches (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id         uuid NOT NULL,
  variant_id        uuid NOT NULL,
  lot_no            text NOT NULL,
  expiry_date       date,
  manufacture_date  date,
  mrp_override_minor bigint,
  supplier_ref      text,
  note              text,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  row_version       bigint NOT NULL DEFAULT 0,
  CONSTRAINT batches_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT batches_mrp_override_chk CHECK (mrp_override_minor IS NULL OR mrp_override_minor >= 0),
  CONSTRAINT batches_variant_fk
    FOREIGN KEY (tenant_id, variant_id) REFERENCES variants (tenant_id, id)
);
CREATE UNIQUE INDEX batches_tenant_variant_lot_key ON batches (tenant_id, variant_id, lot_no);
-- Near-expiry scan and the variant's batch list, earliest expiry first.
CREATE INDEX batches_tenant_expiry_idx ON batches (tenant_id, expiry_date);
CREATE INDEX batches_tenant_variant_idx ON batches (tenant_id, variant_id);

-- Wire the ledger's batch_id to batches (0012 left it nullable, no FK, for T18).
-- Recall trace and server-side FEFO sum movements by batch, so index that path.
ALTER TABLE stock_movements
  ADD CONSTRAINT stock_movements_batch_fk
    FOREIGN KEY (tenant_id, batch_id) REFERENCES batches (tenant_id, id);
CREATE INDEX stock_movements_tenant_batch_loc_idx
  ON stock_movements (tenant_id, batch_id, location_id) WHERE batch_id IS NOT NULL;

-- Near-expiry alert idempotency ledger ---------------------------------------
-- One row per (batch, threshold) once that near-expiry alert has fired. The job
-- inserts ON CONFLICT DO NOTHING and only notifies for inserted rows, so an alert
-- is raised exactly once per batch per threshold (acceptance). expiry_date is a
-- snapshot for the alert payload/report.
CREATE TABLE batch_expiry_alerts (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL,
  batch_id       uuid NOT NULL,
  threshold_days integer NOT NULL,
  expiry_date    date NOT NULL,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  row_version    bigint NOT NULL DEFAULT 0,
  CONSTRAINT batch_expiry_alerts_batch_fk
    FOREIGN KEY (tenant_id, batch_id) REFERENCES batches (tenant_id, id)
);
CREATE UNIQUE INDEX batch_expiry_alerts_tenant_batch_threshold_key
  ON batch_expiry_alerts (tenant_id, batch_id, threshold_days);
