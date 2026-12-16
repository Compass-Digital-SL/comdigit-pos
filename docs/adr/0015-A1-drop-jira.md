# ADR-0015-A1: Drop Jira — tasks are tracked by task id
- **Status:** Accepted (product-owner decision 2026-12-08)
- **Date:** 2026-12-08
- **Amends:** ADR-0015 (branch and commit convention) and MASTER-PLAN §14.

## Context
MASTER-PLAN §14 planned a Jira project (CDPOS) with epics, fix versions and a
GitHub-for-Jira link. It was never set up: all 47 task files still had
`jira: TBD`, the CSV generator was not wired into anything, and branches and
commits already used the task id as an "interim" reference. Keeping the Jira
wording cost context in every session, and the Atlassian connector loads tools
no codebase task needs.

## Decision
- Jira is **not used for development**. The task id `T<nn>` (optionally with a
  `b` suffix, e.g. `T11b`) is the only work reference.
- **Branches:** `(feature|fix|chore)/T<nn>-<kebab-slug>`, checked in CI by
  `scripts/ci/check-branch-name.sh`.
- **Commits:** Conventional Commits with a standalone task id in the subject,
  body or footer, enforced by commitlint. `CDPOS-<n>` and `CDPOS-T<nn>` are no
  longer accepted.
- **Tracking:** status in `docs/plan/PROGRESS.md`, handoffs in
  `docs/plan/handoffs/Txx.md`, milestones and fix versions in the task front
  matter and `ROADMAP.md`. Ad-hoc work and incident or tabletop actions use
  GitHub issues.

## Knock-on effects
- Removed: `docs/plan/jira/`, `scripts/plan/generate-jira-csv.mjs`,
  `scripts/plan/write-back-jira-keys.mjs`, and the `jira` front-matter key.
- Updated: commitlint, the branch check, PR and issue templates, Renovate's
  commit suffix (`T03`), CLAUDE.md, TASK-PROMPT.md, the developer manuals,
  MASTER-PLAN §14–§19 and ROADMAP.
- Not changed: customer-support ticketing (MASTER-PLAN §13, T40, T46 hypercare,
  `docs/manuals/support/`). Whether support uses Jira Service Management is a
  separate decision for T40.

## Why this is safe
- No Jira project or issue existed, so nothing is lost.
- History keeps its `CDPOS-T<nn>` commit suffixes. Linting applies only to new
  commits, and no open branch or PR used the `CDPOS-` form on 2026-12-08.

## Risks to note
- A three-digit task id (`T100`+) would need both patterns widened.
- Re-adopting an issue tracker needs a new ADR.

## Status note
Accepted by the product owner on 2026-12-08 and applied on branch
`chore/T12-context-and-jira-cleanup`.
