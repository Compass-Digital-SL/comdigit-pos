---
id: T37
title: Branding and document designer
milestone: M6
fix_version: v0.6
size: L
components: [admin, core]
labels: [delivery, compliance]
depends_on: [T26, T30]
prerequisites: []
jira: TBD
branch: feature/<jira>-branding-designer
---
# T37 — Branding and document designer

## Goal
Each customer's brand is applied by configuration: logo, colours, receipt/invoice/quotation/label/digital-receipt/email/SMS templates, with live preview, document numbering formats and per-location overrides. **No code changes per customer.**

## Read first
- docs/adr/0012, 0017
- docs/architecture/regulatory.md (VAT-4 fields that templates must keep)

## Scope
**In:**
- Brand settings: logo (raster-ready variants for thermal printers), colours (admin theme + PDFs), business details, footer text, social/QR links, languages per document.
- **Document designer** (block-based, using the T26 template model): drag/keyboard reorder of blocks, conditional sections, field picker, paper sizes (58/80 mm, A4, A5, labels).
- **Live preview** with sample data at each size, and thermal raster preview.
- **Locked mandatory blocks** for tax invoices (gazette fields can't be removed).
- Numbering formats per document type (prefix, location code, year, padding); reset policy (never for tax invoices).
- Per-location overrides (logo, address, footer).
- Email and SMS templates with variables (i18n, preview, test send).
- Template versioning (history, restore) and export/import as part of tenant config YAML (T38).

**Out:** a free-form canvas designer (blocks are enough for R1).

## Deliverables
- Brand settings and logo processing (raster variants for thermal printers).
- Admin document designer with live preview for each paper size.
- Numbering formats service; per-location overrides; email/SMS template editor; template versioning.

## Acceptance criteria
- [ ] A new brand (logo + colours + footer) is applied to receipt, A4 invoice, quotation, label and digital receipt in ≤ 15 min without code (timed walkthrough).
- [ ] Tax invoice templates can't drop mandatory fields (validation test).
- [ ] Previews match printed output (snapshot tests for ESC/POS and PDF).
- [ ] Location overrides apply only to that location's documents.
- [ ] Designer is fully keyboard-operable; preview works at tablet size.

## Tests
- Snapshot tests (renderers), validation tests, E2E for brand setup.

## Docs to update
- docs/manuals/customer/13-branding-and-documents.md (create)
