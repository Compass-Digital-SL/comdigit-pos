# Branch cleanup + merge of the T09→T11b stack — 2026-12-07

- **Scope:** housekeeping session (no feature code). Merged the backlog of open
  PRs, landed the stacked branches on `main`, and deleted stale branches.
- **Merged (squash, one commit per task, in dependency order):**
  - **#11 → `155e31a`** T09 RBAC/override/audit.
  - **#12 → `a734d01`** T10 modules/licence/settings.
  - **#14 → `8ee3656`** T11 design system/i18n/SDK.
  - **#15 → `c8ccafc`** T11b admin shell (Next.js PWA).
  - (**#10** T08 had already merged in an earlier session; the Status table still
    said "PR pending" — corrected to `done`/#10.)
- **The stack was linear and cumulative** (each branch contained all prior tasks'
  commits). Because each parent was squash-merged, the children could not be
  matched by commit; each was rebased with `git rebase --onto origin/main
  <parent>` to replay only its own task's commits, then force-pushed, so `main`
  got exactly one clean squash commit per task.
- **T11 CI fix.** PR #14 was red: `pnpm install --frozen-lockfile` failed with
  `ERR_PNPM_IGNORED_BUILDS: msw@2.15.0` (msw is pulled in transitively; its build
  decision was undecided). Fixed by recording `msw: false` under `allowBuilds:`
  in `pnpm-workspace.yaml` (mirrors the fix T11b already carried). The T11b
  rebase then merged T11b's `@parcel/watcher: false` + `msw: false` block with
  main's `msw: false`; resolved to keep both entries.
- **Branches deleted:** remote `feature/T08/T09/T10/T11-design-system-admin-shell/
  T11-admin-shell` (via `--delete-branch` on merge, plus the stale remote
  `feature/T08`), and local `feature/T08`, `feature/T11-design-system-admin-shell`,
  and the stale **T01-era** `claude/magical-shannon-0ee76f` (local-only, 35.8k
  lines behind main; its only unique content — the ADR-0013-A1 ratification — is
  already in `main`). `release-please--branches--main` left in place (bot-managed).
- **State after:** `main` = `c8ccafc`, local `main` synced, no open PRs, working
  tree clean. Each PR was CI-green against the final `main` before merge (T11b's
  run covered `verify`, `integration`, `web-perf` on the exact merged tree).
- **Follow-up (manual):** two orphaned worktree **directories** remain on disk —
  `.claude/worktrees/magical-shannon-0ee76f` and `…/t02-monorepo-scaffold-751d47`.
  They are deregistered from git (not in `git worktree list`) but hit the Windows
  long-path limit on delete; remove them by hand to reclaim disk.
- **Next task: T12** (user management and platform tools), off the updated `main`.
