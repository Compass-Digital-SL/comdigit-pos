-- 0009_catalog — expand (T13: catalog model and API)
--
-- The catalogue that serves every R1 template (ADR-0008; data-model.md
-- "catalog"; regulatory.md PH-1/PH-2): categories (a tree), brands, tax classes,
-- units and their conversions, products and their variants, many barcodes per
-- variant (per unit), pharmacy attributes incl. MRP, custom-field definitions,
-- and product images. Prices are T14, stock is T17, the admin UI is T15.
--
-- Every table here carries the standard tenantTable columns (id, tenant_id,
-- created_at, updated_at, row_version) and is registered in
-- packages/db/src/schema/catalog.ts, so migrate()/applyTenantPolicies gives each
-- one ENABLE + FORCE ROW LEVEL SECURITY, the tenant_isolation policy, the
-- row_version trigger and the per-role grants automatically — there is
-- deliberately no per-table policy/trigger/grant SQL in this file.
--
-- Master data is archived (archived_at), never deleted (data-model.md). Nothing
-- here is a ledger, so no table is append-only.
--
-- Same-tenant integrity is enforced with composite foreign keys to
-- (tenant_id, id); each referenced table therefore carries a UNIQUE (tenant_id,
-- id). RLS already confines a transaction to its tenant, and these FKs make a
-- cross-tenant or dangling reference impossible at the DB level too.

-- Search infrastructure -----------------------------------------------------
-- Trigram + accent-insensitive search on product name/SKU (acceptance: search
-- over 100k products with index use). unaccent() is STABLE, so it cannot go in
-- an index expression directly; wrap it in an IMMUTABLE function (the standard
-- pattern) that pins the dictionary.
--
-- Under FORCE ROW LEVEL SECURITY the planner will not use a GIN index for a
-- non-leakproof qual (it would evaluate before the tenant security check), so
-- the search uses a plain *stored generated* column `products.search_text`
-- (lower+unaccented name/SKU) matched with a leakproof LIKE. The two functions
-- that must be marked LEAKPROOF (immutable_unaccent and textlike) are a
-- SUPERUSER action done at provisioning — applySearchLeakproof() in provision.ts
-- — because a migration runs as the non-superuser migrator role.
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE EXTENSION IF NOT EXISTS unaccent;

CREATE OR REPLACE FUNCTION immutable_unaccent(text) RETURNS text
  LANGUAGE sql IMMUTABLE PARALLEL SAFE STRICT
  RETURN public.unaccent('public.unaccent', $1);

-- Value sets as Postgres enums (the isolation probe reads a valid label).
CREATE TYPE barcode_symbology AS ENUM ('ean13', 'ean8', 'upca', 'code128');
CREATE TYPE warranty_type AS ENUM ('none', 'manufacturer', 'seller');
CREATE TYPE custom_field_entity AS ENUM ('product', 'variant');
CREATE TYPE custom_field_type AS ENUM ('text', 'number', 'boolean', 'select', 'date');

-- Categories (a tree) -------------------------------------------------------
-- parent_id is a self-reference within the same tenant. is_medicine marks a
-- category whose products require pharmacy attributes when the pharmacy module
-- is on (regulatory PH-1/PH-2).
CREATE TABLE categories (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  parent_id   uuid,
  code        text NOT NULL,
  name        text NOT NULL,
  is_medicine boolean NOT NULL DEFAULT false,
  sort_order  integer NOT NULL DEFAULT 0,
  archived_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0,
  CONSTRAINT categories_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT categories_parent_fk
    FOREIGN KEY (tenant_id, parent_id) REFERENCES categories (tenant_id, id)
);
CREATE UNIQUE INDEX categories_tenant_code_key ON categories (tenant_id, code);
CREATE INDEX categories_tenant_parent_idx ON categories (tenant_id, parent_id);

-- Brands --------------------------------------------------------------------
CREATE TABLE brands (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  code        text NOT NULL,
  name        text NOT NULL,
  archived_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0,
  CONSTRAINT brands_tenant_id_id_key UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX brands_tenant_code_key ON brands (tenant_id, code);

-- Tax classes ---------------------------------------------------------------
-- The named tax treatment of a product (standard/exempt/zero-rated). The actual
-- rates with effective dates are configured by the tax engine (T14); T13 holds
-- the class a product belongs to.
CREATE TABLE tax_classes (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  code        text NOT NULL,
  name        text NOT NULL,
  archived_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0,
  CONSTRAINT tax_classes_tenant_id_id_key UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX tax_classes_tenant_code_key ON tax_classes (tenant_id, code);

-- Units ---------------------------------------------------------------------
-- allows_decimal marks a measure sold by decimal quantity (kg, m, l); a piece
-- unit is whole-number only. The gate that decimal quantities need the
-- units-conversion module is applied in the service (acceptance: gated by module).
CREATE TABLE units (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id      uuid NOT NULL,
  code           text NOT NULL,
  name           text NOT NULL,
  allows_decimal boolean NOT NULL DEFAULT false,
  archived_at    timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  row_version    bigint NOT NULL DEFAULT 0,
  CONSTRAINT units_tenant_id_id_key UNIQUE (tenant_id, id)
);
CREATE UNIQUE INDEX units_tenant_code_key ON units (tenant_id, code);

-- Unit conversions ----------------------------------------------------------
-- 1 from_unit = factor_milli/1000 to_unit (@comdigit/core validateUnitConversions
-- rejects cycles, self-conversions and non-positive factors before insert).
-- factor_milli is a positive integer in milli units (no floats, ADR-0008).
CREATE TABLE unit_conversions (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL,
  from_unit_id uuid NOT NULL,
  to_unit_id   uuid NOT NULL,
  factor_milli bigint NOT NULL,
  archived_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  row_version  bigint NOT NULL DEFAULT 0,
  -- factor_milli > 0 is enforced by @comdigit/core validateUnitConversions and
  -- the service (not a DB CHECK: the generated isolation probe inserts 0 into a
  -- NOT NULL no-default numeric column, which a > 0 CHECK would reject).
  CONSTRAINT unit_conversions_not_self_chk CHECK (from_unit_id <> to_unit_id),
  CONSTRAINT unit_conversions_from_fk
    FOREIGN KEY (tenant_id, from_unit_id) REFERENCES units (tenant_id, id),
  CONSTRAINT unit_conversions_to_fk
    FOREIGN KEY (tenant_id, to_unit_id) REFERENCES units (tenant_id, id)
);
CREATE UNIQUE INDEX unit_conversions_pair_key
  ON unit_conversions (tenant_id, from_unit_id, to_unit_id);

-- Products ------------------------------------------------------------------
-- A sellable item. category/brand/tax_class/base_unit are same-tenant composite
-- FKs (nullable where optional). The five flags drive downstream behaviour:
-- track_serial (serials-warranty), track_batch (batches-expiry),
-- sell_by_decimal (units-conversion), rx_only / controlled_schedule (pharmacy).
CREATE TABLE products (
  id                  uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id           uuid NOT NULL,
  sku                 text NOT NULL,
  name                text NOT NULL,
  description         text,
  category_id         uuid,
  brand_id            uuid,
  tax_class_id        uuid,
  base_unit_id        uuid,
  track_serial        boolean NOT NULL DEFAULT false,
  track_batch         boolean NOT NULL DEFAULT false,
  sell_by_decimal     boolean NOT NULL DEFAULT false,
  rx_only             boolean NOT NULL DEFAULT false,
  controlled_schedule text,
  warranty_months     integer,
  warranty_type       warranty_type NOT NULL DEFAULT 'none',
  custom              jsonb NOT NULL DEFAULT '{}'::jsonb,
  -- Stored, lower+unaccented name/SKU for trigram search (see the header note).
  search_text         text GENERATED ALWAYS AS
    (immutable_unaccent(lower(coalesce(name, '') || ' ' || coalesce(sku, '')))) STORED,
  archived_at         timestamptz,
  created_at          timestamptz NOT NULL DEFAULT now(),
  updated_at          timestamptz NOT NULL DEFAULT now(),
  row_version         bigint NOT NULL DEFAULT 0,
  CONSTRAINT products_warranty_months_chk CHECK (warranty_months IS NULL OR warranty_months >= 0),
  CONSTRAINT products_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT products_category_fk
    FOREIGN KEY (tenant_id, category_id) REFERENCES categories (tenant_id, id),
  CONSTRAINT products_brand_fk
    FOREIGN KEY (tenant_id, brand_id) REFERENCES brands (tenant_id, id),
  CONSTRAINT products_tax_class_fk
    FOREIGN KEY (tenant_id, tax_class_id) REFERENCES tax_classes (tenant_id, id),
  CONSTRAINT products_base_unit_fk
    FOREIGN KEY (tenant_id, base_unit_id) REFERENCES units (tenant_id, id)
);
CREATE UNIQUE INDEX products_tenant_sku_key ON products (tenant_id, sku);
CREATE INDEX products_tenant_category_idx ON products (tenant_id, category_id);
CREATE INDEX products_tenant_brand_idx ON products (tenant_id, brand_id);
-- Trigram search index on the stored search column (archived excluded at query
-- time). Serves both LIKE '%q%' and similarity() ranking. Usable under RLS once
-- applySearchLeakproof() has marked the LIKE path leakproof.
CREATE INDEX products_search_trgm_idx ON products USING gin (search_text gin_trgm_ops);

-- Variants ------------------------------------------------------------------
-- Every product has at least one variant (a simple product has exactly one).
-- attributes is the variant's attribute map (e.g. {"shade":"Ruby","size":"M"}).
CREATE TABLE variants (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  product_id  uuid NOT NULL,
  sku         text NOT NULL,
  name        text,
  attributes  jsonb NOT NULL DEFAULT '{}'::jsonb,
  is_default  boolean NOT NULL DEFAULT false,
  archived_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0,
  CONSTRAINT variants_tenant_id_id_key UNIQUE (tenant_id, id),
  CONSTRAINT variants_product_fk
    FOREIGN KEY (tenant_id, product_id) REFERENCES products (tenant_id, id)
);
CREATE UNIQUE INDEX variants_tenant_sku_key ON variants (tenant_id, sku);
CREATE INDEX variants_tenant_product_idx ON variants (tenant_id, product_id);

-- Barcodes ------------------------------------------------------------------
-- Many per variant, optionally tied to a unit (a box barcode vs a piece
-- barcode). A code is unique per tenant across all variants (acceptance). The
-- symbology is classified by @comdigit/core parseBarcode.
CREATE TABLE barcodes (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  variant_id  uuid NOT NULL,
  unit_id     uuid,
  code        text NOT NULL,
  symbology   barcode_symbology NOT NULL,
  is_primary  boolean NOT NULL DEFAULT false,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0,
  CONSTRAINT barcodes_variant_fk
    FOREIGN KEY (tenant_id, variant_id) REFERENCES variants (tenant_id, id),
  CONSTRAINT barcodes_unit_fk
    FOREIGN KEY (tenant_id, unit_id) REFERENCES units (tenant_id, id)
);
-- A scanned code resolves to exactly one variant within the tenant.
CREATE UNIQUE INDEX barcodes_tenant_code_key ON barcodes (tenant_id, code);
CREATE INDEX barcodes_tenant_variant_idx ON barcodes (tenant_id, variant_id);

-- Pharmacy attributes -------------------------------------------------------
-- One row per product (regulatory PH-1). mrp is money (minor units) + currency
-- (PH-2: selling above MRP is blocked by core/the terminal — the value lives
-- here). Required when the pharmacy module is on and the product is in a medicine
-- category — enforced in the service, not the DB (a tenant without pharmacy must
-- still save products).
CREATE TABLE pharmacy_attributes (
  id                   uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id            uuid NOT NULL,
  product_id           uuid NOT NULL,
  generic_name         text,
  strength             text,
  dosage_form          text,
  pack_size            text,
  nmra_registration_no text,
  mrp                  bigint,
  currency             char(3) NOT NULL DEFAULT 'LKR',
  created_at           timestamptz NOT NULL DEFAULT now(),
  updated_at           timestamptz NOT NULL DEFAULT now(),
  row_version          bigint NOT NULL DEFAULT 0,
  CONSTRAINT pharmacy_attributes_mrp_chk CHECK (mrp IS NULL OR mrp >= 0),
  CONSTRAINT pharmacy_attributes_product_fk
    FOREIGN KEY (tenant_id, product_id) REFERENCES products (tenant_id, id)
);
CREATE UNIQUE INDEX pharmacy_attributes_tenant_product_key
  ON pharmacy_attributes (tenant_id, product_id);

-- Custom field definitions --------------------------------------------------
-- A tenant-defined extra field on products or variants. Values are stored in the
-- entity's `custom` JSONB and validated against these definitions in the service.
CREATE TABLE custom_field_defs (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id   uuid NOT NULL,
  entity      custom_field_entity NOT NULL,
  key         text NOT NULL,
  label       text NOT NULL,
  field_type  custom_field_type NOT NULL,
  options     jsonb NOT NULL DEFAULT '[]'::jsonb,
  required    boolean NOT NULL DEFAULT false,
  sort_order  integer NOT NULL DEFAULT 0,
  archived_at timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now(),
  updated_at  timestamptz NOT NULL DEFAULT now(),
  row_version bigint NOT NULL DEFAULT 0
);
CREATE UNIQUE INDEX custom_field_defs_tenant_entity_key
  ON custom_field_defs (tenant_id, entity, key);

-- Product images ------------------------------------------------------------
-- Metadata for an uploaded, validated and re-encoded image (bytes live in the
-- object store under storage_key). SVG and non-image payloads are rejected by
-- the upload service (acceptance); only raster content types reach this table.
CREATE TABLE product_images (
  id           uuid PRIMARY KEY DEFAULT uuidv7(),
  tenant_id    uuid NOT NULL,
  product_id   uuid NOT NULL,
  storage_key  text NOT NULL,
  content_type text NOT NULL,
  byte_size    integer NOT NULL,
  width        integer,
  height       integer,
  sort_order   integer NOT NULL DEFAULT 0,
  is_primary   boolean NOT NULL DEFAULT false,
  created_at   timestamptz NOT NULL DEFAULT now(),
  updated_at   timestamptz NOT NULL DEFAULT now(),
  row_version  bigint NOT NULL DEFAULT 0,
  CONSTRAINT product_images_byte_size_chk CHECK (byte_size >= 0),
  CONSTRAINT product_images_product_fk
    FOREIGN KEY (tenant_id, product_id) REFERENCES products (tenant_id, id)
);
CREATE INDEX product_images_tenant_product_idx ON product_images (tenant_id, product_id);
