# T06 follow-up — main CI scanners green — 2026-12-05
- **Context:** PRs #4–#6 were squash-merged while their branches predated T03's
  CI workflow, so their scanner jobs (trivy, osv-scanner, actionlint) never ran
  green before landing. The gates were **latent**: `verify` + `integration`
  passed, but three scanner jobs went red the first time `push: main` ran the
  full workflow (run 47467266330). trivy even failed on an unrelated docs-only
  PR (#7), confirming a persistent repo-state finding, not a diff finding.
- **Fixed (real fixes, no severity thresholds lowered, no ignore files added):**
  1. **trivy** — `infra/walg/Dockerfile` had no non-root `USER` (DS-0002, HIGH;
     `postgres:18` runs as root by default). Added `USER postgres` before the
     runtime `CMD`. The api/agent images already set `USER node`. Verified with
     `trivy fs --scanners misconfig --severity HIGH,CRITICAL` → 0 findings.
  2. **osv-scanner** — `esbuild@0.18.20` (via `@esbuild-kit/core-utils`, pulled
     transitively by drizzle-kit, T04) was flagged by GHSA-67mh-4wv8-2f99. Added
     an `overrides: { esbuild: ">=0.25.0" }` in `pnpm-workspace.yaml` (pnpm 11
     reads overrides from there, alongside `minimumReleaseAge`/`allowBuilds` —
     not from `package.json`). Lock now resolves esbuild to 0.28.2 / 0.25.12,
     both already in the tree so `minimumReleaseAge` (7d) is satisfied.
  3. **actionlint** — `bundle.yml` had a dead `tmp="$(mktemp)"` (SC2034, the
     `node -e` writes to `$images_json` directly). Removed the line.
- **How to test:** `trivy fs --scanners vuln,secret,misconfig --severity HIGH,CRITICAL .`,
  `osv-scanner scan source --lockfile=pnpm-lock.yaml`, `actionlint`, and `pnpm verify` — all green.
