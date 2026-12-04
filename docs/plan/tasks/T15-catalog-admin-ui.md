---
id: T15
title: Catalog admin UI
milestone: M3
fix_version: v0.3
size: L
components: [admin]
labels: [mobile, module-catalog]
depends_on: [T11, T13, T14]
prerequisites: []
jira: TBD
branch: feature/<jira>-catalog-admin-ui
---
# T15 — Catalog admin UI

## Goal
Fast, responsive back-office screens to manage the catalogue and prices, including **camera barcode capture on phones**, so an owner can add a product from the shop floor.

## Read first
- docs/plan/tasks/T13, T14 (APIs)
- CLAUDE.md §3 (UI rules), docs/architecture/performance-budgets.md

## Scope
**In:**
- Products list (virtualised, filters, search, bulk archive/category change).
- Product editor: variants matrix, units/conversions, barcodes (scan or generate), prices per level/location/unit, tax class, serial/batch flags, warranty, pharmacy attributes, custom fields, images.
- Categories (tree, drag/drop and keyboard), brands, units, tax classes, price levels, custom field definitions.
- **Phone layout:** quick add product (camera scan → name → price → save) and a camera price lookup.
- Keyboard: `Ctrl+K` actions, `N` new, `/` search, form shortcuts.

**Out:** import/export (T16), labels (T27).

## Deliverables
- `apps/admin/app/(app)/catalog/**`: products list and editor, categories, brands, units, tax classes, price levels, custom fields.
- Phone quick-add and camera price-lookup screens.
- Catalog actions registered in the hotkey registry and `Ctrl+K`.

## Acceptance criteria
- [ ] All screens verified at 360 px, tablet and desktop (screenshots in PR).
- [ ] Quick add product on a phone with camera scan in ≤ 30 s (timed walkthrough).
- [ ] The products list stays smooth with 100k products (virtualised; ≤ 200 ms filter response).
- [ ] Fields appear only for enabled modules (e.g. pharmacy fields hidden for retail).
- [ ] Keyboard-only create/edit flow works.
- [ ] Validation errors from the API are shown inline (problem+json mapping).

## Tests
- Component tests; Playwright E2E for create product with variants and barcodes (desktop + mobile viewport).

## Docs to update
- docs/manuals/customer/03-products-and-prices.md (screens, phone quick add)
