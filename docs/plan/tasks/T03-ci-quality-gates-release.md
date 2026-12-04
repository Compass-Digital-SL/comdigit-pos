---
id: T03
title: CI pipeline, quality gates and release automation
milestone: M1
fix_version: v0.1
size: M
components: [infra]
labels: [ci, security]
depends_on: [T02]
prerequisites:
  - Repo admin access to set repository secrets and the RELEASE_MANAGERS variable
jira: TBD
branch: chore/<jira>-ci-pipeline
---
# T03 — CI pipeline, quality gates and release automation

## Goal
Set up GitHub Actions CI, the security scanners, the repo hygiene files and release-please, with the compensating controls GitHub Free needs (ADR-0015).

## Read first
- docs/adr/0015-ci-cd-and-release-channels.md, 0016
- docs/architecture/security.md (supply chain)

## Scope
**In:**
- `ci.yml`, `nightly.yml`, `release-please.yml`, and a `release.yml` skeleton (build + sign comes in T06/T21/T28).
- Scanners; PR and issue templates; CODEOWNERS; Renovate config.
- A branch-name and Jira-key check.
- A direct-push detector.
- Repo settings documented.

**Out:** building and signing bundles (T06), Windows/Android builds (T21/T28).

## Deliverables
- `ci.yml` (PR + main):
  - pnpm install with frozen lockfile and cache.
  - Turbo-affected lint, typecheck, unit, build.
  - Integration tests against a **Postgres 18 service container**.
  - gitleaks, osv-scanner, Semgrep CE (with custom rules: no raw string SQL, no `if (tenant` literals placeholder).
  - Path filters to save minutes.
- `nightly.yml`: full test run, dependency audit, direct-push report (commits on `main` without a PR are listed in an issue).
- `release-please.yml` (manifest mode, one platform version) and `release.yml`, with these guards:
  - abort unless `github.actor` is in `vars.RELEASE_MANAGERS`;
  - the tag must be reachable from `main`.
- `.github/pull_request_template.md` with the Definition of Done checklist, `CODEOWNERS`, issue templates (bug, task) and `renovate.json` (grouped, majors manual, respects minimumReleaseAge).
- A PR title/branch check: branch matches `^(feature|fix|chore)/(CDPOS-\d+|T\d\d)-`.

## Acceptance criteria
- [ ] A PR runs CI and all jobs pass on the scaffold; total CI time ≤ 10 min.
- [ ] A PR introducing a fake secret, a vulnerable dependency, or raw string SQL fails the relevant scanner.
- [ ] A branch named outside the convention fails the check.
- [ ] release-please opens a Release PR after a `feat:` merge (validated on a test branch or by dry run).
- [ ] `release.yml` aborts for an actor not in RELEASE_MANAGERS (demonstrated with a dry-run input).
- [ ] Repo settings documented: squash-only, delete branch on merge, Dependabot alerts on.

## Tests
- Workflow lint (actionlint) in CI; Semgrep rule fixtures.

## Docs to update
- docs/manuals/developer/10-ci-cd-and-releases.md (create)
- docs/architecture/security.md (scanner rows)
