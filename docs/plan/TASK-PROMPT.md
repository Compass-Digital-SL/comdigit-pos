# How to run a task

Each task runs in its own Claude Code session. After a task's PR is open, run `/clear` and start the next task with the prompt below. Only the task number changes.

## The prompt

```
Execute COMDIGIT POS task T07. Read CLAUDE.md, docs/plan/PROGRESS.md (handoff notes),
then docs/plan/tasks/T07-*.md and follow it exactly. Create the branch named in the
task, implement, run pnpm verify, update the manuals and PROGRESS.md, commit with the
Jira key, push and open a PR. Do not change locked decisions in docs/adr without
proposing an ADR amendment first.
```

Tips:
- Run tasks **in order** unless the task's `depends_on` list allows otherwise. Check `PROGRESS.md` first.
- Some tasks list **human prerequisites** (accounts, hardware, advisers). Have them ready before you start that task, or the session will stop and ask.
- Merge each task's PR before starting a task that depends on it.
- If a session stops mid-task, start a new session with: `Continue COMDIGIT POS task T07 from the handoff notes in docs/plan/PROGRESS.md.`

## Task file format

Every file in `docs/plan/tasks/` has YAML front matter followed by fixed sections:

```markdown
---
id: T13
title: Catalog model and API
milestone: M3            # M1..M7 (Release 1)
fix_version: v0.3        # Jira Fix Version
size: L                  # S=3, M=5, L=8 story points
components: [api, db, core]
labels: [module-catalog]
depends_on: [T05, T08, T10]
prerequisites: []        # human actions needed before starting
jira: TBD                # filled in when Jira issues exist
branch: feature/<jira>-catalog-model
---

# T13 — Catalog model and API
## Goal
## Read first
## Scope (in / out)
## Deliverables
## Acceptance criteria
## Tests
## Docs to update
```

The shared Definition of Done lives in `CLAUDE.md` §6 and is not repeated in each task file.

## Regenerating the Jira import

`node scripts/plan/generate-jira-csv.mjs` rebuilds `docs/plan/jira/jira-import.csv` from the task front matter. See `docs/plan/jira/README.md`.
