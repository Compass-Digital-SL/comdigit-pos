# ADR-0017: Feature modules, templates, configuration as code, no forks
- **Status:** Accepted
- **Date:** 2026-12-04

## Context
The business goal is to **reduce repeat development to near zero**. Customers need different features: some use POs and GRNs, some don't; pharmacies need batches; hardware shops need decimal quantities. Per-customer code forks would destroy that goal.

## Decision
- **Module registry** (`packages/modules`): each module declares its id, dependencies, permissions, settings schema (Zod), POS features, navigation entries and report entries. R1 modules are listed in `docs/architecture/modules-and-templates.md`.
- **Gating:** a module is available only if it is **licensed** (ADR-0010) **and enabled** for the tenant. It is checked in three places: API route guard, admin navigation and POS feature registry.
- **Settings hierarchy:** platform defaults → tenant → location → terminal, validated per module schema.
- **Business templates:** 9 in R1 (general retail, fancy/gift, mobile phones, computers, hardware/building, electrical, electronics, cosmetics, pharmacy). Each presets modules, settings, tax, units, roles, keymap, document templates and sample categories.
- **Tenant configuration as code:** a full YAML export/import of a tenant's configuration (not transactional data), so deliveries can be rehearsed on staging and applied repeatably.
- **Customisation ladder:**
  1. Template.
  2. Module toggles.
  3. Settings.
  4. Branding and documents.
  5. Custom fields (JSONB, tenant-defined).
  6. API integration.
  7. A genuinely new need becomes a **generic module** in core.
- **Never fork per customer:** no tenant-specific branches, conditionals or builds. A lint rule (T38) rejects tenant-id literals in application code. **Automated provisioning tests** (T38) provision every template from scratch in CI and run the core journeys using configuration only.

## Consequences
- Some customer requests take longer, because they must be generalised. In exchange, every customer benefits and maintenance stays linear.

## Alternatives considered
- **Per-customer branches or forks:** what the team does today. Rejected; it's the problem this product solves.
