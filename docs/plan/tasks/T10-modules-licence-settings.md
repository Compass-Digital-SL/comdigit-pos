---
id: T10
title: Modules, licence and settings
milestone: M2
fix_version: v0.2
size: M
components: [api, core]
labels: [security, module-licensing]
depends_on: [T09]
prerequisites:
  - Generate the Compass licence signing key pair offline (procedure in this task); keep the private key off the repo and out of CI
jira: TBD
branch: feature/<jira>-modules-licence-settings
---
# T10 — Modules, licence and settings

## Goal
Feature availability comes from the module registry and an **Ed25519-signed licence file**. Settings are hierarchical (platform → tenant → location → terminal) and schema-validated. Clients learn what they can do from `/me/capabilities`.

## Read first
- docs/adr/0010-licensing-and-service-periods.md, 0017
- docs/architecture/modules-and-templates.md

## Scope
**In:**
- `packages/modules`: `defineModule`, dependency resolution, settings schemas, the R1 module catalogue as definitions (empty feature stubs).
- Licence: format (customer id, licensed modules, limits for locations/terminals including phones/users, service period end, channel, issued/expiry), Ed25519 verification (public key embedded), a CLI `licence sign` for Compass ops (offline key), install/replace via API (platform role).
- Module states per tenant (enabled/disabled within the licence); dependency enforcement.
- Settings service with hierarchy resolution and caching; validated per module schema.
- The route guard checks module licensed + enabled.
- `/me/capabilities`: modules, permissions, key settings, limits for UI/POS.
- Limits enforced: creating a terminal/location/user beyond the licence fails.
- **Selling never blocked:** expired service only flags `support_expired`.

**Out:** fleet console licence issuing UI (T39); UI toggles (T12/T38).

## Deliverables
- `packages/modules/*`, the `licensing-settings` module, the `licence` CLI in `apps/agent` or `scripts/`, a key-generation procedure in the developer manual.

## Acceptance criteria
- [ ] A tampered licence (any byte) is rejected; a missing licence → demo mode limits.
- [ ] Disabling a module returns 404/403 on its routes and removes it from capabilities.
- [ ] Enabling a module whose dependency is off fails with a clear error.
- [ ] Terminal, location and user limits are enforced; phones count as terminals.
- [ ] Settings resolve correctly across 4 levels (property tests); invalid values are rejected by schema.
- [ ] Expired service period → POS selling and sync still work (test); the back office shows a banner.

## Tests
- Unit (resolution, dependency graph), integration (guards, limits), property tests for settings merge.

## Docs to update
- docs/manuals/customer/14-settings-and-modules.md (create)
- docs/manuals/support/09-licences-and-renewals.md (create)
- docs/manuals/developer/06-adding-a-module.md (create)
