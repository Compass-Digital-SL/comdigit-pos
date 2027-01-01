-- 0016_returns_refunds — expand (T24: void, reverse, returns and refunds)
--
-- Post-sale corrections as **new linked transactions** (docs/architecture/data-model.md
-- "Sales and payments"; MASTER-PLAN §7 sale actions; sync-protocol §5 `sale.reverse`
-- and `return.complete`, C11). A reversal undoes a whole sale; a return undoes part
-- of it and may repeat. The original sale is never rewritten: a full reversal only
-- flips its `status` to `reversed`; the link back lives on `sale_returns.original_sale_id`.
-- The money and stock movement is carried by the rows here and by new append-only ledger
-- entries (stock_movements reason `return`/`reversal`, credit/loyalty `reversal`).
--
-- Expand/contract: adds new enums and tables only; the one change to an existing
-- object is new ENUM *values* are not needed (sale_status already has 'reversed',
-- stock_movements.reason already has 'return'/'reversal', the ledger reasons already
-- have 'reversal'), so N-1 API/POS keep working. Each table carries the standard
-- tenantTable columns and is registered in packages/db/src/schema/returns.ts, so
-- migrate()/applyTenantPolicies gives it FORCE ROW LEVEL SECURITY, the
-- tenant_isolation policy, the row_version trigger and the per-role grants — no
-- policy/trigger/grant SQL here.

-- Enum value sets (mirrored in schema/returns.ts) --------------------------------
CREATE TYPE sale_return_kind AS ENUM ('reversal', 'return');
CREATE TYPE return_disposition AS ENUM ('restock', 'writeoff');

-- Sale returns (header): one per reversal or return -----------------------------
CREATE TABLE sale_returns (
  id                     uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id              uuid NOT NULL,
  -- The sale being undone. NULL only for a blind (no-receipt) return (sales.refund).
  original_sale_id       uuid,
  kind                   sale_return_kind NOT NULL,
  blind                  boolean NOT NULL DEFAULT false,
  terminal_id            uuid NOT NULL,
  location_id            uuid NOT NULL,
  reason                 text NOT NULL,
  business_date          date NOT NULL,
  occurred_at            timestamptz NOT NULL,
  currency               char(3) NOT NULL DEFAULT 'LKR',
  -- Total money refunded to the customer (sum of refund tenders), minor units.
  refund_total_minor     bigint NOT NULL DEFAULT 0,
  -- Loyalty points reversed (earned on the original sale), and credit reversed.
  loyalty_reversed       integer NOT NULL DEFAULT 0,
  credit_reversed_minor  bigint NOT NULL DEFAULT 0,
  -- The manager (staff id) who authorised the action when the operator lacked the
  -- permission (audited override), if any.
  authorised_by          text,
  command_id             uuid,
  -- Manual reference when reversing another terminal's sale offline (C11).
  offline_reference      text,
  flags                  jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at            timestamptz NOT NULL DEFAULT now(),
  row_version            bigint NOT NULL DEFAULT 0,
  CONSTRAINT sale_returns_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT sale_returns_original_sale_fk
    FOREIGN KEY (tenant_id, original_sale_id) REFERENCES sales (tenant_id, id),
  CONSTRAINT sale_returns_terminal_fk
    FOREIGN KEY (tenant_id, terminal_id) REFERENCES terminals (tenant_id, id),
  CONSTRAINT sale_returns_location_fk
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);
CREATE INDEX sale_returns_tenant_original_idx ON sale_returns (tenant_id, original_sale_id);
CREATE INDEX sale_returns_tenant_business_date_idx ON sale_returns (tenant_id, business_date);

-- Sale return lines: one per line returned --------------------------------------
CREATE TABLE sale_return_lines (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id         uuid NOT NULL,
  return_id         uuid NOT NULL,
  -- The original sale line number (NULL on a blind return).
  sale_line_no      integer,
  variant_id        uuid NOT NULL,
  product_id        uuid,
  name              text,
  qty_milli         numeric(14,3) NOT NULL,
  disposition       return_disposition NOT NULL DEFAULT 'restock',
  writeoff_reason   text,
  net_minor         bigint NOT NULL DEFAULT 0,
  tax_minor         bigint NOT NULL DEFAULT 0,
  gross_minor       bigint NOT NULL DEFAULT 0,
  batch             jsonb NOT NULL DEFAULT '[]'::jsonb,
  serials           jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  row_version       bigint NOT NULL DEFAULT 0,
  CONSTRAINT sale_return_lines_return_fk
    FOREIGN KEY (tenant_id, return_id) REFERENCES sale_returns (tenant_id, id),
  CONSTRAINT sale_return_lines_variant_fk
    FOREIGN KEY (tenant_id, variant_id) REFERENCES variants (tenant_id, id)
);
CREATE INDEX sale_return_lines_tenant_return_idx ON sale_return_lines (tenant_id, return_id);
CREATE INDEX sale_return_lines_tenant_variant_idx ON sale_return_lines (tenant_id, variant_id);

-- Refund tenders: one per payout on a return ------------------------------------
CREATE TABLE sale_refund_tenders (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id        uuid NOT NULL,
  return_id        uuid NOT NULL,
  seq              integer NOT NULL,
  kind             tender_kind NOT NULL,
  amount_minor     bigint NOT NULL,
  currency         char(3) NOT NULL DEFAULT 'LKR',
  -- The bank-machine refund reference (required for a card refund, C11).
  card_reference   text,
  points_refunded  integer,
  customer_id      uuid,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  row_version      bigint NOT NULL DEFAULT 0,
  CONSTRAINT sale_refund_tenders_return_fk
    FOREIGN KEY (tenant_id, return_id) REFERENCES sale_returns (tenant_id, id)
);
CREATE INDEX sale_refund_tenders_tenant_return_idx ON sale_refund_tenders (tenant_id, return_id);
