-- 0010_pricing — expand (T14: pricing, tax, MRP, discount and loyalty-earn engine)
--
-- The server-side configuration the pricing engine (packages/core T14) reads:
-- price levels, the price list, tax rates with effective dates, and the tenant's
-- pricing/VAT settings (regulatory VAT-1/VAT-2/VAT-3; ADR-0008; ADR-0018). The
-- calculation itself lives in packages/core and is shared with the offline POS;
-- these tables only hold the inputs.
--
-- Every table carries the standard tenantTable columns and is registered in
-- packages/db/src/schema/pricing.ts, so migrate()/applyTenantPolicies gives each
-- ENABLE + FORCE ROW LEVEL SECURITY, the tenant_isolation policy, the row_version
-- trigger and the per-role grants automatically — no per-table policy/trigger/
-- grant SQL here.
--
-- Money is bigint minor units (ADR-0008); rates are integer ppm. Master data is
-- archived, never deleted. Nothing here is a ledger. Same-tenant integrity uses
-- composite FKs to (tenant_id, id); customer_level_id has no FK yet (customers
-- and their pricing tiers arrive in T31) and is a plain uuid.

-- Value sets as Postgres enums (the isolation probe reads a valid label).
CREATE TYPE pricing_mode AS ENUM ('inclusive', 'exclusive');

-- Price levels (retail / wholesale / trade …) ------------------------------
CREATE TABLE price_levels (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  code        text NOT NULL,
  name        text NOT NULL,
  sort_order  integer NOT NULL DEFAULT 0,
  archived_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0,
  CONSTRAINT price_levels_tenant_id_id_key UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX price_levels_tenant_code_key ON price_levels (tenant_id, code);

-- Prices (the price list) --------------------------------------------------
-- One unit price, scoped by any combination of price level, location, selling
-- unit and customer level, bounded by effective dates. A null scope column means
-- "applies to any value" — resolvePrice() in core picks the most specific match.
CREATE TABLE prices (
  id                uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id         uuid NOT NULL,
  variant_id        uuid NOT NULL,
  price_level_id    uuid,
  location_id       uuid,
  unit_id           uuid,
  customer_level_id uuid,
  effective_from    timestamptz NOT NULL DEFAULT now(),
  effective_to      timestamptz,
  unit_price        bigint NOT NULL,
  currency          char(3) NOT NULL DEFAULT 'LKR',
  archived_at       timestamptz,
  created_at        timestamptz NOT NULL DEFAULT now(),
  updated_at        timestamptz NOT NULL DEFAULT now(),
  row_version       bigint NOT NULL DEFAULT 0,
  CONSTRAINT prices_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT prices_effective_window CHECK (effective_to IS NULL OR effective_to > effective_from),
  CONSTRAINT prices_variant_fk
    FOREIGN KEY (tenant_id, variant_id) REFERENCES variants (tenant_id, id),
  CONSTRAINT prices_price_level_fk
    FOREIGN KEY (tenant_id, price_level_id) REFERENCES price_levels (tenant_id, id),
  CONSTRAINT prices_location_fk
    FOREIGN KEY (tenant_id, location_id) REFERENCES locations (tenant_id, id),
  CONSTRAINT prices_unit_fk
    FOREIGN KEY (tenant_id, unit_id) REFERENCES units (tenant_id, id)
);
CREATE INDEX prices_tenant_variant_idx ON prices (tenant_id, variant_id);

-- Tax rates (VAT-2) --------------------------------------------------------
-- A rate (ppm) for a tax class, effective over a date range. VAT 18% = 180000;
-- exempt / zero-rated = 0. resolveRate() in core picks the rate effective at the
-- sale time.
CREATE TABLE tax_rates (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL,
  tax_class_id   uuid NOT NULL,
  ppm            integer NOT NULL,
  effective_from timestamptz NOT NULL DEFAULT now(),
  effective_to   timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  row_version    bigint NOT NULL DEFAULT 0,
  CONSTRAINT tax_rates_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT tax_rates_ppm_nonneg CHECK (ppm >= 0),
  CONSTRAINT tax_rates_effective_window CHECK (effective_to IS NULL OR effective_to > effective_from),
  CONSTRAINT tax_rates_class_fk
    FOREIGN KEY (tenant_id, tax_class_id) REFERENCES tax_classes (tenant_id, id)
);
CREATE INDEX tax_rates_tenant_class_idx ON tax_rates (tenant_id, tax_class_id);

-- Pricing / VAT settings (VAT-1/VAT-3) -------------------------------------
-- One row per tenant: how prices are expressed (inclusive/exclusive), cash
-- rounding step (1/100/500/1000 minor units), base currency, VAT registration
-- flag and the 9-digit TIN, and the default tax class for new products.
CREATE TABLE pricing_settings (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id            uuid NOT NULL,
  pricing_mode         pricing_mode NOT NULL DEFAULT 'inclusive',
  cash_rounding_step   integer NOT NULL DEFAULT 1,
  base_currency        char(3) NOT NULL DEFAULT 'LKR',
  vat_registered       boolean NOT NULL DEFAULT false,
  vat_tin              text,
  default_tax_class_id uuid,
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  row_version          bigint NOT NULL DEFAULT 0,
  CONSTRAINT pricing_settings_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT pricing_settings_tenant_key UNIQUE (tenant_id),
  CONSTRAINT pricing_settings_tax_class_fk
    FOREIGN KEY (tenant_id, default_tax_class_id) REFERENCES tax_classes (tenant_id, id)
);
