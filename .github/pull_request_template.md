<!--
  Title: Conventional Commits + task id, e.g.
    feat(api): add catalog routes T13
  Branch: (feature|fix|chore)/T<nn>-<slug>  (checked in CI)
-->

## What and why

<!-- One or two sentences. Link the task: docs/plan/tasks/Txx-*.md -->

Task: `T__`

## How to test

<!-- Commands, steps, or screenshots (UI: 360 px, tablet, desktop). -->

## Acceptance criteria

<!-- Copy the checklist from the task file and tick what this PR demonstrates. -->

- [ ] …

## Definition of Done (the canonical list; CLAUDE.md points here)

- [ ] Every acceptance criterion is demonstrated (tests, or screenshots for UI) and ticked above.
- [ ] `pnpm verify` green locally and in CI.
- [ ] Security checklist items touched are satisfied; no new high/critical scanner findings.
- [ ] Performance budgets unaffected (or improved).
- [ ] UI verified at 360 px, tablet and desktop; keyboard flow verified on desktop POS screens. *(N/A if no UI)*
- [ ] Manuals (customer / developer / support) and architecture docs updated.
- [ ] `docs/plan/handoffs/Txx.md` written (≤ 2 KB, `pnpm check:handoffs`); task status row updated in `docs/plan/PROGRESS.md`.
- [ ] No customer-specific code; no new hard-coded user-facing strings.
- [ ] No locked decision (MASTER-PLAN / ADR) changed silently; amendments proposed if needed.
- [ ] `/code-review` run on the diff and findings addressed.
