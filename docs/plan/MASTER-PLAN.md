# COMDIGIT POS — Master Plan (revision 3)

> **Status:** Approved 2026-12-04 (revision 3). This is the locked master plan. Decisions change only through an ADR amendment in `docs/adr/`. Task-level detail lives in `docs/plan/tasks/`.

This file is the index. Each section lives in its own file under [`master/`](master/), with its text unchanged, so a task reads only the section it cites. A citation `MASTER-PLAN §N` means the file for section N below.

| § | Section | File |
|---|---|---|
| 0 | Context and decisions | [master/00-context-and-decisions.md](master/00-context-and-decisions.md) |
| 1 | Offline billing, power cuts and phone billing | [master/01-offline-billing-power-cuts-phone.md](master/01-offline-billing-power-cuts-phone.md) |
| 2 | Technology decisions | [master/02-technology-decisions.md](master/02-technology-decisions.md) |
| 3 | Hosting: every customer has their own database, in one of two places | [master/03-hosting-own-database-per-customer.md](master/03-hosting-own-database-per-customer.md) |
| 4 | Architecture: microservices? No | [master/04-architecture-microservices-no.md](master/04-architecture-microservices-no.md) |
| 5 | Tenancy, modules, templates and zero-dev delivery | [master/05-tenancy-modules-templates.md](master/05-tenancy-modules-templates.md) |
| 6 | Data and sync rules | [master/06-data-and-sync-rules.md](master/06-data-and-sync-rules.md) |
| 7 | POS UX, mobile, hardware and certification | [master/07-pos-ux-mobile-hardware-and-certification.md](master/07-pos-ux-mobile-hardware-and-certification.md) |
| 8 | Card payments: how the POS and the bank card machine stay in step | [master/08-card-payments-and-terminal-sync.md](master/08-card-payments-and-terminal-sync.md) |
| 9 | Security, PDPA and incident response | [master/09-security-pdpa-and-incident-response.md](master/09-security-pdpa-and-incident-response.md) |
| 10 | Backups and DR | [master/10-backups-and-dr.md](master/10-backups-and-dr.md) |
| 11 | Regulatory acceptance criteria | [master/11-regulatory-acceptance-criteria.md](master/11-regulatory-acceptance-criteria.md) |
| 12 | Performance budgets and realistic testing | [master/12-performance-budgets-and-testing.md](master/12-performance-budgets-and-testing.md) |
| 13 | Support and operations | [master/13-support-and-operations.md](master/13-support-and-operations.md) |
| 14 | Task tracking | [master/14-task-tracking.md](master/14-task-tracking.md) |
| 15 | CI/CD and releases | [master/15-ci-cd-and-releases.md](master/15-ci-cd-and-releases.md) |
| 16 | Task plan | [master/16-task-plan.md](master/16-task-plan.md) |
| 17 | This session after approval (T00) | [master/17-this-session-after-approval.md](master/17-this-session-after-approval.md) |
| 18 | Your prerequisites | [master/18-your-prerequisites.md](master/18-your-prerequisites.md) |
| 19 | Verification | [master/19-verification.md](master/19-verification.md) |
