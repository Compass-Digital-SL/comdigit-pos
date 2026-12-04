---
id: T13
title: Catalog model and API
milestone: M3
fix_version: v0.3
size: L
components: [api, db]
labels: [module-catalog, compliance, performance]
depends_on: [T08, T10]
prerequisites: []
jira: TBD
branch: feature/<jira>-catalog-model
---
# T13 — Catalog model and API

## Goal
A catalogue that serves every R1 template: categories, brands, units with conversions (decimal qty), products and variants, many barcodes, internal barcode generation, serial/warranty terms, **pharmacy attributes incl. MRP**, custom fields, images and fast search.

## Read first
- docs/architecture/data-model.md (catalog), modules-and-templates.md, regulatory.md (PH-1, PH-2)
- docs/adr/0008

## Scope
**In:**
- Tables: `categories` (tree), `brands`, `units`, `unit_conversions`, `products`, `variants` (attribute values, e.g. shade/size), `barcodes` (per variant + unit, unique per tenant), `tax_classes`, `pharmacy_attributes`, `custom_field_defs`, `product_images`.
- Product flags: `track_serial`, `track_batch`, `sell_by_decimal`, `rx_only`, `controlled_schedule`.
- Warranty terms (months, type) per product.
- Internal barcode generator (EAN-13 with tenant prefix 2xx and check digit, in `packages/core`).
- Barcode parsing util in core (EAN/UPC/Code128; scale barcodes reserved for R3).
- Custom fields (definitions + JSONB values validated).
- Images (upload to S3-compatible storage, resize, re-encode; type sniffing).
- **Search:** Postgres `pg_trgm` + `unaccent` on name/SKU/barcode, ranked; archived products excluded.
- `row_version` on every table for sync.
- Gated by module: variants, units-conversion, serials-warranty, batches-expiry and pharmacy fields only when the module is enabled.

**Out:** prices (T14), admin UI (T15), stock (T17).

## Deliverables
- The `catalog` module (routes, services, contracts), core utils (barcode generate/parse with tests), seeds per template category set.

## Acceptance criteria
- [ ] CRUD + archive for all entities; master data archived, never deleted.
- [ ] Barcode uniqueness per tenant enforced; a variant can have several barcodes and unit barcodes (box vs piece).
- [ ] Unit conversions validated (no cycles; factors as integers in milli units).
- [ ] Pharmacy attributes required when the pharmacy module is on and the product is in a medicine category; MRP stored in minor units.
- [ ] Search ≤ 50 ms p95 over 100k products (EXPLAIN shows index use).
- [ ] Image upload rejects SVG and non-image payloads; max size enforced.
- [ ] Isolation suite green for all catalogue tables.

## Tests
- Unit/property tests for barcode generation and parsing; integration and search performance tests on synthetic data.

## Docs to update
- docs/manuals/customer/03-products-and-prices.md (create: products, variants, units, barcodes, pharmacy fields)
- docs/architecture/data-model.md (catalog)
