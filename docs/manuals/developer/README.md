# COMDIGIT POS — Developer & Delivery Manual

For Compass Digital developers and delivery engineers: how the platform is built, how to change it safely, and how to deliver it to a new customer **without writing customer-specific code**.

## How we work (read this first)
1. **The plan is locked.** `docs/plan/MASTER-PLAN.md` > `docs/adr/*` > `docs/architecture/*` > task files. A decision changes only through an ADR amendment (`docs/adr/NNNN-*.md`, status *Proposed*), approved by the team.
2. **One task per session.** Tasks `T00`–`T46` live in `docs/plan/tasks/`. Start a fresh AI session (or a fresh head) per task with the prompt in `docs/plan/TASK-PROMPT.md`. The repo is the memory: CLAUDE.md → PROGRESS.md → task file → handoffs of its `depends_on` tasks → its "Read first" docs.
3. **Branch → PR → squash merge.** Branch names: `feature|fix|chore/T<nn>-slug`. Conventional Commits with the task id. No direct pushes to `main` (team rule; GitHub Free can't enforce it).
4. **Definition of Done:** the checklist in `.github/pull_request_template.md` (the one canonical copy), ticked in the PR.
7. **Where things live:** [`docs/architecture/file-map.md`](../../architecture/file-map.md).
5. **Tracking:** tasks are tracked by task id in `docs/plan/` (status in `PROGRESS.md`, milestones and fix versions in `ROADMAP.md`); ad-hoc work uses GitHub issues (ADR-0015-A1).
6. **Never** add customer-specific code. A customer need becomes configuration, a template, a custom field, or a generic module (ADR-0017).

## Table of contents
| # | Chapter | File | Written by | Status |
|---|---|---|---|---|
| 1 | Local setup (Windows and Linux), Docker services, first run | 01-local-setup.md | T02 | todo |
| 2 | Architecture tour: apps, packages, modules, request and POS flows | 02-architecture-tour.md | T05, T11 | todo |
| 3 | Coding standards: TypeScript, Biome, boundaries, money/qty rules, i18n, commits | 03-coding-standards.md | T02 | todo |
| 4 | Database: Drizzle, migrations (expand/contract), RLS, seeds, synthetic data | 04-database-and-migrations.md | T04 | todo |
| 5 | API: modules, route registry, validation, errors, tenant context | 05-api-modules-and-routes.md | T05, T08 | todo |
| 6 | Adding a module; permissions; settings schemas; templates | 06-adding-a-module.md | T10, T38 | todo |
| 7 | POS client and sync: local DB, journal, self-check, sync client, keymap | 07-pos-client-and-sync.md | T20, T21 | todo |
| 8 | Printing and hardware: template model, renderers, Rust plugin, Bluetooth | 08-printing-and-hardware.md | T26, T28 | todo |
| 9 | Testing: unit, property, integration, E2E, performance, chaos | 09-testing.md | T42, T44 | todo |
| 10 | CI/CD and releases: workflows, scanners, release-please, channels, signing | 10-ci-cd-and-releases.md | T03, T46 | todo |
| 11 | Provisioning customers: cells, self-owned servers, wizard, config YAML | 11-provisioning-customers.md | T06, T38 | todo |
| 12 | Fleet operations: agent, console, updates, freezes, licences, renewals | 12-fleet-operations.md | T39 | todo |
| 13 | Security practices: ASVS checklist, secrets, threat model, reviews | 13-security-practices.md | T43 | todo |
| 14 | Observability: Sentry, uptime, logs, alerts | 14-observability.md | T41 | todo |

## Reference
- Architecture docs: `docs/architecture/README.md`
- Decisions: `docs/adr/README.md`
- Roadmap and tasks: `docs/plan/ROADMAP.md`
