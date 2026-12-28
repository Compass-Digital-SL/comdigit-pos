# CI/CD and releases

How continuous integration, the security scanners and release automation work,
and the repo settings that back them. Decisions: **ADR-0015** (CI/CD and release
channels on GitHub Free) and **ADR-0016** (security baseline / supply chain).

## Why it looks like this

The org is on **GitHub Free with a private repo**. On that plan, protected
branches, rulesets and environment approvals are not available, and CodeQL /
secret scanning need paid Advanced Security. So enforcement is replaced by
**discipline plus compensating controls**: git hooks, CODEOWNERS, a PR
checklist, scanners in CI, release guards, and a nightly direct-push report.

## Workflows

| Workflow | Trigger | What it does |
|---|---|---|
| `ci.yml` | PR + push to `main` | The gate. See below. |
| `nightly.yml` | 18:00 UTC daily + manual | Full `pnpm verify`, integration tests, dependency audit, **direct-push report**. |
| `release-please.yml` | push to `main` | Maintains the Release PR (one platform version + changelog). |
| `release.yml` | version tag `v*.*.*` + manual | **Skeleton.** Release-manager + tag-reachability guards; build/sign added in T06/T21/T28. |

### `ci.yml` jobs

- **changes** — `dorny/paths-filter`. Docs-only PRs skip the heavy code jobs;
  secret/config scanners still run.
- **verify** — `pnpm install --frozen-lockfile`, then Biome lint, dependency-cruiser
  boundaries, and **Turbo-affected** typecheck + unit tests + build. On a PR the
  affected set is computed against the PR base; on `main` everything runs.
- **integration** — the suites run against a **Postgres 18 service container**
  (`DATABASE_URL` is exported). No package defines `test:integration` yet; the
  DB-backed suites arrive with T04/T05 and run automatically once present.
- **gitleaks / semgrep / osv-scanner / trivy** — see *Scanners*.
- **actionlint** — lints workflow YAML (only when workflows change).
- **branch-name** — `scripts/ci/check-branch-name.sh` on PRs.

Budget: path filters + Turbo caching keep a scaffold PR well under the 10-minute
target and inside the 2,000 free minutes/month. **Windows minutes count double**,
so Windows/Android builds are **tag-only** (`release.yml`), never on PRs.

## Scanners (ADR-0016)

| Scanner | Scope | Fails on |
|---|---|---|
| **gitleaks** | full git history | any secret |
| **Semgrep CE** | `apps/`, `packages/` with `.semgrep/comdigit.yml` | custom rule match |
| **osv-scanner** | `pnpm-lock.yaml` | known vulnerability |
| **Trivy** | working tree (`fs`: vuln, secret, misconfig) | HIGH/CRITICAL |
| **Trivy** (`bundle.yml`) | API and agent images | HIGH/CRITICAL that has a released fix (`--ignore-unfixed`), except the dated entries in `infra/trivy-image-ignore.yaml` |

Custom Semgrep rules live in `.semgrep/comdigit.yml` with fixtures in
`.semgrep/comdigit.ts`; CI validates them with `semgrep --test .semgrep` before
scanning. Current rules: `no-raw-string-sql` and `no-tenant-conditional`
(starter rules, refined in T05 and T38). The fixture file is excluded from the
real scan and from Biome.

> **Note.** Semgrep CE does not run natively on Windows — validate rules in CI
> (Linux) or via Docker/WSL locally.

## Dependencies — Renovate

`renovate.json`: grouped non-major updates, **majors require Dependency
Dashboard approval** (never auto-merged), `minimumReleaseAge: 7 days`
(mirrors `.npmrc`/`pnpm-workspace.yaml`), weekly schedule (Asia/Colombo),
lockfile maintenance, and GitHub Actions pins kept current. Security
(OSV) alerts bypass the age delay. Commits are `chore: … T03` (no scope,
plus a task reference) so they satisfy `commitlint.config.mjs`.

## Branch, commit and PR conventions

- **Branch:** `(feature|fix|chore)/T<nn>-<kebab-slug>`, checked by
  `scripts/ci/check-branch-name.sh`. The task id may carry a `b` suffix (`T11b`):
  the same reference `commitlint` accepts (ADR-0015-A1). The `T<nn>` id is
  **always required — chore and CI branches included**; a branch like
  `chore/ci-hardening` fails the `branch-name` check. Cross-cutting work with no
  task of its own (a CI or tooling fix, a flaky-test stabilisation) takes the id of
  the **task that enabled it or that it unblocks** — e.g. a CI fix surfaced while
  integrating T21 is `chore/T21-ci-hardening`. Use that same id in the commit.
- **Commit:** Conventional Commits + a task reference (enforced by the
  `commit-msg` hook) — `commitlint` rejects a commit with no `T<nn>` in the
  subject, body or footer, so the same "use the enabling/nearest task" rule applies.
- **PR:** use `.github/pull_request_template.md` (Definition of Done checklist);
  CODEOWNERS requests review. Reviews cannot be *required* on Free — it is a team
  rule.

## Releases (release-please, manifest mode)

1. Conventional Commits drive **release-please**. It keeps a Release PR open with
   the next **single platform version** (`.release-please-manifest.json`,
   `release-please-config.json`) and `CHANGELOG.md`.
2. Merging the Release PR tags `vX.Y.Z` → triggers `release.yml`.
3. `release.yml` **guards** (wired now): the actor must be in
   `vars.RELEASE_MANAGERS`; a tag release must be **reachable from `main`**.
   Build + sign steps (signed server bundles, Windows installer, Android AAB)
   land in T06 / T21 / T28. **Signing keys are never stored in GitHub** — they
   come from an offline/HSM step.
4. Channels: `staging` (every merge) → `beta` → `stable`, plus `security-only`.
   Promotion and channel freeze are manual workflows (added with the delivery
   tasks).

## Repo settings (must be configured by a repo admin)

These are **not** code; set them once in GitHub → Settings:

- **General → Pull Requests:** *Allow squash merging* only (disable merge
  commits and rebase). Set *Automatically delete head branches*.
- **Default squash commit message:** "Pull request title and description" so the
  squashed commit keeps the Conventional-Commit title and the `(#<n>)` suffix the
  direct-push report relies on.
- **Code security → Dependabot alerts:** **on** (free; complements osv-scanner).
- **Secrets and variables → Actions:**
  - Variable `RELEASE_MANAGERS` = comma/space-separated GitHub logins allowed to
    release.
  - Secrets named `STAGING_*` / `PROD_*` as deployment tasks need them. **No
    signing keys in GitHub.**
- **CODEOWNERS:** replace the placeholder team in `.github/CODEOWNERS` with real
  logins/teams.

If the org later moves to **GitHub Team**, these compensating controls become
enforced rulesets and environments with no redesign (ADR-0015).

## Known follow-ups

- Renovate's `github-actions` manager pins action tags; the CLI scanners
  installed by release download (gitleaks pinned; osv-scanner/Trivy/actionlint
  fetched latest) are **not** version-managed by Renovate — pin + bump them
  deliberately if reproducibility of the tool versions becomes a concern.
- `release.yml` is a guard-only skeleton until T06/T21/T28 add build + sign.
