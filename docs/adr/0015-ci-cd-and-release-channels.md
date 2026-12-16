# ADR-0015: CI/CD and release channels on GitHub Free
- **Status:** Accepted — amended by **[0015-A1](0015-A1-drop-jira.md) (Accepted)**: Jira is not used; branches and commits carry the task id. The Decision below is updated to match.
- **Date:** 2026-12-04

## Context
The org stays on **GitHub Free with a private repo**. On that plan, protected branches, rulesets, environment secrets and environment approvals aren't available for private repos. CodeQL and secret scanning need paid Advanced Security. Actions minutes are limited to 2,000 per month, and Windows minutes count double.

## Decision
- **Trunk-based:** short-lived branches `feature|fix|chore/T<nn>-slug` → PR → **squash merge** to `main`. Repo settings: squash-only, delete branch on merge.
- **CI (`ci.yml`)** on PRs and `main`:
  - Turbo-affected lint (Biome), typecheck, unit and integration tests (Postgres 18 service container), build.
  - Scanners: gitleaks, osv-scanner, Semgrep CE; Trivy on images.
  - Playwright smoke (desktop and mobile viewports) on `main`.
  - Path filters and Turbo caching keep usage within the free minutes. Windows and Android builds run on release tags only.
- **Compensating controls** for unenforced protections:
  - lefthook pre-commit (gitleaks, Biome) and pre-push (`pnpm verify`).
  - CODEOWNERS and a PR template checklist. Team rule: **no direct pushes to `main`**. A nightly workflow reports any direct push.
  - Release and publish workflows abort unless `github.actor` is in `RELEASE_MANAGERS` and the tag is reachable from `main`.
  - Secrets are repo-level, named `STAGING_*` / `PROD_*`. Signing keys are never stored in GitHub; they are used from an offline/HSM step at release time (see the security runbook).
- **Releases:**
  1. Conventional Commits drive **release-please**: one platform semver and a changelog.
  2. Merging the Release PR tags `vX.Y.Z` and builds signed server bundles, the signed Windows installer and the signed Android AAB.
  3. Channels: `staging` (every merge), `beta` (canary customers), `stable`, and `security-only`. Promotion beta → stable is a manual workflow after the soak period. A **channel freeze** halts a bad release.
- **Migrations:** expand/contract only, backward-compatible with the previous API and N-1 POS clients.
- **Upgrade path:** if the org moves to GitHub Team, the compensating controls become enforced rulesets and environments without redesign.

## Consequences
- Discipline replaces enforcement. Code review must catch direct pushes and skipped checks.

## Alternatives considered
- **Public repo:** enforced protections for free, but exposes commercial source. Rejected by the team.
