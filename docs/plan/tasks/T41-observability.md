---
id: T41
title: Observability
milestone: M7
fix_version: v0.7
size: M
components: [api, admin, pos-desktop, pos-mobile, agent, infra]
labels: [ops, security, performance]
depends_on: [T39]
prerequisites:
  - Sentry organisation (free/team plan) and DSNs per app
jira: TBD
branch: feature/<jira>-observability
---
# T41 — Observability

## Goal
Problems are seen before customers call: error tracking across every app (PII scrubbed), uptime checks, structured logs, terminal fleet health and alerting to Compass ops.

## Read first
- docs/adr/0016, docs/architecture/security.md (logging rows), performance-budgets.md

## Scope
**In:**
- **Sentry** in api, worker, admin, fleet, POS desktop (JS + Rust panic hook), Android, agent; environment = instance; release = platform version; source maps uploaded in CI; **PII scrubbing** (server-side rules + `beforeSend` + denylist of fields); sampling for performance traces.
- **Uptime Kuma** (on Compass ops) checks for every customer hostname and API health.
- **Logs:** pino JSON → local rotation on each server; agent ships error-level summaries in its heartbeat; a log retention policy.
- **Metrics in the fleet console:** API p95 by route class, error rate, DB size, backup age, restore test status, terminals offline / unsynced age / quarantine counts.
- **Alerting** (email + Telegram/WhatsApp for on-call): instance down, error spike, backup age > 26 h, restore test failed, disk > 80%, terminal unsynced > 24 h, security events (lockout spikes, revoked device contact).
- Runbook links from each alert.

**Out:** a full metrics stack (Prometheus/Grafana); revisit after R1.

## Deliverables
- Sentry SDK setup with PII scrubbing in every app; source-map upload in CI.
- Uptime Kuma checks on Compass ops; log rotation and retention config.
- Fleet console metrics panels and alert rules with runbook links.

## Acceptance criteria
- [ ] A thrown test error in each app appears in Sentry with release and environment, and **without** personal data (test payload with phone/email/name is scrubbed).
- [ ] Taking an instance down raises an alert within 2 minutes.
- [ ] Backup age and restore test failures alert (simulated).
- [ ] Terminal unsynced > 24 h alerts and shows in the fleet console.
- [ ] Observability overhead keeps all performance budgets (measured).

## Tests
- Scrubbing tests, alert simulations, a budget regression check.

## Docs to update
- docs/manuals/developer/14-observability.md (create)
- docs/manuals/support/04-troubleshooting.md (alert → runbook map)
- docs/architecture/security.md (Sentry PII row)
