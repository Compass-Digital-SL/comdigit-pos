---
id: T00
title: Planning bootstrap
milestone: M1
fix_version: v0.1
size: S
components: [docs]
labels: [planning]
depends_on: []
prerequisites: []
jira: TBD
branch: main (initial commit)
---
# T00 — Planning bootstrap

## Goal
Create the repository and the complete, locked planning set so every later task can run in a fresh session using only the repo as memory.

## Read first
- docs/plan/MASTER-PLAN.md

## Scope
**In:** private repo `Compass-Digital-SL/comdigit-pos`; CLAUDE.md; master plan, roadmap, progress, task prompt; 47 task files; ADRs 0001–0018; architecture docs; manual skeletons; Jira CSV + generator; .gitignore, LICENSE, README.
**Out:** any application code (T02+).

## Deliverables
- Everything listed in scope, committed to `main` (the only direct commit to `main`, by exception).

## Acceptance criteria
- [x] Private repo exists with all docs on `main`.
- [x] Each task file T00–T46 has front matter, goal, scope, deliverables, acceptance criteria, tests, docs to update.
- [x] ADRs 0001–0018 exist and are indexed.
- [x] `docs/plan/jira/jira-import.csv` is generated from the task files (or Jira issues exist and keys are written back).
- [x] PROGRESS.md has the T00 handoff entry.

## Tests
- `node scripts/plan/generate-jira-csv.mjs` runs without errors and produces 47 stories + 11 epics.

## Docs to update
- docs/plan/PROGRESS.md
