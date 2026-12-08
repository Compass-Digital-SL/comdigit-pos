<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 15. CI/CD and releases (GitHub Free, private)

- **Branching:** trunk-based: `feature/T13-slug` → PR → squash-merge to `main`.
- **`ci.yml`:** Turbo-affected lint, typecheck, unit and integration tests (Postgres 18 service container), builds, scanners, Playwright smoke (desktop and mobile viewports). Path filters keep usage within 2,000 free minutes. Windows and Android builds run on release tags only.
- **Compensating controls** (protections aren't enforced on Free): lefthook pre-push `pnpm verify`; CODEOWNERS; PR checklist; no direct pushes by team rule; release workflows check the actor against `RELEASE_MANAGERS` and that the tag is on `main`; secrets prefixed `STAGING_*`/`PROD_*`.
- **Staging:** every merge to `main` builds bundles → `staging` channel → the Compass staging cell's agent updates itself.
- **Release:**
  1. release-please opens a Release PR (changelog and platform semver).
  2. Merging tags `vX.Y.Z` and builds signed server bundles, the **signed Windows installer** and the **signed Android AAB** (Play internal testing track).
  3. Promote to **beta** (canary customers), then **stable**. Agents update in their maintenance windows; the Android Play rollout is staged. A **channel freeze** switch halts a bad release.
- **Migrations:** expand/contract only, compatible with N-1 POS clients and the previous API, so rollback is always safe.

---

