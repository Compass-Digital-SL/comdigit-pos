-- 0015_sales_payments — expand (T23: checkout, payments and sale ingestion)
--
-- A completed sale and the tenders that settled it (docs/architecture/data-model.md
-- "sales", "payments"; sync-protocol §5 `sale.complete`). The server recomputes
-- totals with @comdigit/core on ingestion and flags mismatches in `sales.flags`;
-- it never rewrites what the customer paid (sync-protocol §1.4). A sale's `id` is
-- the client-generated `sale_id` dedup key, and (tenant_id, terminal_id, receipt_no)
-- is unique for per-terminal numbering + gap detection (data-model "Numbering").
--
-- Expand/contract: adds new types and tables only; no existing column changes, so
-- the N-1 API/POS keep working. Each table carries the standard tenantTable columns
-- and is registered in packages/db/src/schema/{sales,payments}.ts, so migrate()/
-- applyTenantPolicies gives it FORCE ROW LEVEL SECURITY, the tenant_isolation
-- policy, the row_version trigger and the per-role grants (append-only ledgers get
-- INSERT + SELECT only) — no policy/trigger/grant SQL here.

-- Enum value sets (mirrored in schema/sales.ts and schema/payments.ts) -----------
CREATE TYPE sale_channel AS ENUM ('pos', 'phone', 'backoffice', 'online');
CREATE TYPE sale_status AS ENUM ('completed', 'voided', 'reversed');
CREATE TYPE tender_kind AS ENUM ('cash', 'card', 'qr', 'bank', 'account', 'loyalty');
CREATE TYPE card_tender_state AS ENUM ('approved', 'uncertain', 'voided');
CREATE TYPE credit_ledger_reason AS ENUM ('sale', 'payment', 'adjustment', 'reversal');
CREATE TYPE loyalty_ledger_reason AS ENUM ('earn', 'redeem', 'expire', 'adjust', 'reversal');

-- Sales -------------------------------------------------------------------------
CREATE TABLE sales (
  id                     uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id              uuid NOT NULL,
  terminal_id            uuid NOT NULL,
  location_id            uuid NOT NULL,
  receipt_no             text NOT NULL,
  receipt_seq            integer NOT NULL,
  channel                sale_channel NOT NULL DEFAULT 'pos',
  status                 sale_status NOT NULL DEFAULT 'completed',
  business_date          date NOT NULL,
  occurred_at            timestamptz NOT NULL,
  currency               char(3) NOT NULL DEFAULT 'LKR',
  pricing_mode           text NOT NULL DEFAULT 'exclusive',
  subtotal_minor         bigint NOT NULL DEFAULT 0,
  line_discount_minor    bigint NOT NULL DEFAULT 0,
  order_discount_minor   bigint NOT NULL DEFAULT 0,
  net_minor              bigint NOT NULL DEFAULT 0,
  tax_total_minor        bigint NOT NULL DEFAULT 0,
  total_minor            bigint NOT NULL DEFAULT 0,
  cash_rounding_minor    bigint NOT NULL DEFAULT 0,
  payable_minor          bigint NOT NULL DEFAULT 0,
  change_minor           bigint NOT NULL DEFAULT 0,
  loyalty_earned         integer NOT NULL DEFAULT 0,
  loyalty_redeemed       integer NOT NULL DEFAULT 0,
  customer_id            uuid,
  customer_name          text,
  reversal_of            uuid,
  command_id             uuid,
  flags                  jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at             timestamptz NOT NULL DEFAULT now(),
  updated_at             timestamptz NOT NULL DEFAULT now(),
  row_version            bigint NOT NULL DEFAULT 0,
  CONSTRAINT sales_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT sales_tenant_terminal_receipt_key UNIQUE (tenant_id, terminal_id, receipt_no),
  CONSTRAINT sales_terminal_fk
    FOREIGN KEY (tenant_id, terminal_id) REFERENCES terminals (tenant_id, id),
  CONSTRAINT sales_location_fk
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id)
);
CREATE INDEX sales_tenant_business_date_idx ON sales (tenant_id, business_date);
CREATE INDEX sales_tenant_customer_idx ON sales (tenant_id, customer_id);

-- Sale lines --------------------------------------------------------------------
CREATE TABLE sale_lines (
  id                           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id                    uuid NOT NULL,
  sale_id                      uuid NOT NULL,
  line_no                      integer NOT NULL,
  variant_id                   uuid NOT NULL,
  product_id                   uuid,
  category_id                  uuid,
  name                         text,
  unit_id                      uuid,
  qty_milli                    numeric(14,3) NOT NULL,
  unit_price_minor             bigint NOT NULL,
  line_discount_minor          bigint NOT NULL DEFAULT 0,
  order_discount_share_minor   bigint NOT NULL DEFAULT 0,
  tax_class_id                 uuid,
  tax_ppm                      integer NOT NULL DEFAULT 0,
  net_minor                    bigint NOT NULL DEFAULT 0,
  tax_minor                    bigint NOT NULL DEFAULT 0,
  gross_minor                  bigint NOT NULL DEFAULT 0,
  mrp_minor                    bigint,
  batch                        jsonb NOT NULL DEFAULT '[]'::jsonb,
  serials                      jsonb NOT NULL DEFAULT '[]'::jsonb,
  created_at                   timestamptz NOT NULL DEFAULT now(),
  updated_at                   timestamptz NOT NULL DEFAULT now(),
  row_version                  bigint NOT NULL DEFAULT 0,
  CONSTRAINT sale_lines_sale_fk
    FOREIGN KEY (tenant_id, sale_id) REFERENCES sales (tenant_id, id),
  CONSTRAINT sale_lines_variant_fk
    FOREIGN KEY (tenant_id, variant_id) REFERENCES variants (tenant_id, id)
);
CREATE INDEX sale_lines_tenant_sale_idx ON sale_lines (tenant_id, sale_id);
CREATE INDEX sale_lines_tenant_variant_idx ON sale_lines (tenant_id, variant_id);

-- Sale tenders ------------------------------------------------------------------
CREATE TABLE sale_tenders (
  id               uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id        uuid NOT NULL,
  sale_id          uuid NOT NULL,
  seq              integer NOT NULL,
  kind             tender_kind NOT NULL,
  amount_minor     bigint NOT NULL,
  currency         char(3) NOT NULL DEFAULT 'LKR',
  points_redeemed  integer,
  customer_id      uuid,
  meta             jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
  row_version      bigint NOT NULL DEFAULT 0,
  CONSTRAINT sale_tenders_sale_fk
    FOREIGN KEY (tenant_id, sale_id) REFERENCES sales (tenant_id, id)
);
CREATE INDEX sale_tenders_tenant_sale_idx ON sale_tenders (tenant_id, sale_id);

-- Card tenders (ADR-0011 safeguards; no card data — PCI out of scope) ------------
CREATE TABLE card_tenders (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id            uuid NOT NULL,
  sale_id              uuid NOT NULL,
  tender_seq           integer NOT NULL,
  approval_code        text,
  last4                char(4),
  state                card_tender_state NOT NULL,
  void_reference       text,
  authorised_by        text,
  amount_minor         bigint NOT NULL,
  currency             char(3) NOT NULL DEFAULT 'LKR',
  resolved_at          timestamptz,
  resolved_by_user_id  text,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  row_version          bigint NOT NULL DEFAULT 0,
  CONSTRAINT card_tenders_sale_fk
    FOREIGN KEY (tenant_id, sale_id) REFERENCES sales (tenant_id, id)
);
CREATE INDEX card_tenders_tenant_sale_idx ON card_tenders (tenant_id, sale_id);
CREATE INDEX card_tenders_tenant_state_idx ON card_tenders (tenant_id, state);

-- Customer credit ledger (append-only; C8). Balance = signed sum ----------------
CREATE TABLE customer_credit_ledger (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL,
  customer_id    uuid NOT NULL,
  sale_id        uuid,
  amount_minor   bigint NOT NULL,
  currency       char(3) NOT NULL DEFAULT 'LKR',
  reason         credit_ledger_reason NOT NULL,
  note           text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  row_version    bigint NOT NULL DEFAULT 0
);
CREATE INDEX customer_credit_ledger_tenant_customer_idx
  ON customer_credit_ledger (tenant_id, customer_id);

-- Loyalty ledger (append-only; C9). Balance = signed sum of points --------------
CREATE TABLE loyalty_ledger (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL,
  customer_id    uuid NOT NULL,
  sale_id        uuid,
  points         integer NOT NULL,
  reason         loyalty_ledger_reason NOT NULL,
  note           text,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  row_version    bigint NOT NULL DEFAULT 0
);
CREATE INDEX loyalty_ledger_tenant_customer_idx ON loyalty_ledger (tenant_id, customer_id);
