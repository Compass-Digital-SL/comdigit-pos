# Stack merge T09 → T11b — 2026-12-07
Full original: `git log -- docs/plan/handoffs/T11b-stack-merge.md`. Housekeeping only, no feature code.

## Decisions / deviations
- Squash-merged in dependency order: #11 T09 (`155e31a`), #12 T10 (`a734d01`), #14 T11 (`8ee3656`), #15 T11b (`c8ccafc`). T08 (#10) had merged earlier.
- **Stacked branches after a squash-merge:** replay only the child's own commits with `git rebase --onto origin/main <parent>`, then force-push the child.
- T11 CI fix: `ERR_PNPM_IGNORED_BUILDS: msw` → record `msw: false` under `allowBuilds:`. **Every new transitive install script needs an explicit `allowBuilds` decision.**
- Merged feature branches and a stale T01-era branch were deleted; `release-please--branches--main` is bot-managed, leave it.

## Follow-ups
- None open (orphaned `.claude/worktrees/` dirs since removed).

## How to test
- `git log --oneline main` shows one squash commit per task.

## Next
T12 off the updated `main`.
