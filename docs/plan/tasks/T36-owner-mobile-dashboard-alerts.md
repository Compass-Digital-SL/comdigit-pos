---
id: T36
title: Owner mobile dashboard and alerts
milestone: M5
fix_version: v0.5
size: M
components: [admin, api]
labels: [mobile, performance]
depends_on: [T11, T23]
prerequisites: []
jira: TBD
branch: feature/<jira>-owner-dashboard
---
# T36 — Owner mobile dashboard and alerts

> **R1: the owner logs in via the phone's browser — this dashboard is a
> responsive web/PWA view, no native app (ADR-0013-A1).** This task was already
> PWA/web-based, so no scope change; noted here because the owner use case drove
> the decision.

## Goal
The owner can watch the business live from a phone: sales by location and terminal (incl. phone terminals), open shifts and drawer cash, terminal health, and push alerts for things that need attention.

## Read first
- MASTER-PLAN §0 (owner monitoring), docs/architecture/performance-budgets.md (admin)
- docs/architecture/sync-protocol.md (terminal health)

## Scope
**In:**
- **Dashboard (phone-first, PWA):** today vs. comparable day; sales by location/terminal; top products; tender mix; open shifts with expected drawer cash; terminals online/offline with unsynced age; low stock and near-expiry counts.
- **Live updates** over SSE fed by `pg_notify` from outbox events; reconnect and backfill.
- **Alerts** (configurable per user):
  - large discount/override, void/reversal spike, no-sale;
  - cash variance at close beyond threshold, card reconciliation variance;
  - terminal offline > N hours with unsynced sales, sync quarantine items;
  - low stock, near-expiry, negative stock;
  - support/service period ending.
- Delivery by **web push** (VAPID) + in-app inbox; optional SMS for critical alerts.
- Alert rules stored per tenant/user; deduplication and quiet hours.

**Out:** native mobile app for owners (PWA is enough for R1).

## Deliverables
- Admin owner dashboard (phone-first) with SSE live updates.
- Alerts module: rules, deduplication, quiet hours, web push (VAPID), in-app inbox, optional SMS.
- SSE endpoint backed by `pg_notify`.

## Acceptance criteria
- [ ] A sale synced from any terminal appears on the dashboard within 5 s (SSE).
- [ ] Mobile LCP ≤ 2.0 s and INP ≤ 200 ms on the reference phone (Lighthouse CI).
- [ ] Web push works on Android Chrome and installed iOS PWA (manual check noted).
- [ ] Alerts are deduplicated (one alert per condition per window) and respect quiet hours.
- [ ] Location-scoped managers see only their locations.
- [ ] SSE connections are cheap: 100 concurrent dashboard clients on the 2 GB server stay within API budgets.

## Tests
- Integration (SSE fan-out, alert rules), Playwright mobile E2E, a load test for SSE.

## Docs to update
- docs/manuals/customer/12-reports-and-dashboard.md (dashboard, alerts, install on phone)
