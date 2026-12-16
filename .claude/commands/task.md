---
description: Start a COMDIGIT POS task (Txx) with the minimum reading list
argument-hint: Txx
---
Start task $ARGUMENTS. Read only what the task needs, in this order, and nothing else up front:

1. `docs/plan/PROGRESS.md` — status row and open follow-ups for $ARGUMENTS.
2. The task file `docs/plan/tasks/$ARGUMENTS-*.md`. Note its front matter: `depends_on`, `branch`.
3. `docs/plan/handoffs/<id>.md` for each id in `depends_on` (each ≤ 2 KB), plus any `in-review` task this branch stacks on.
4. The task's "Read first" list. For a `MASTER-PLAN §N` citation open only `docs/plan/master/NN-*.md`; never the whole plan.
5. `docs/architecture/file-map.md` to find code; open code files by the part you need.

Then: confirm `git status` is clean and `main` is up to date, create the task's `branch`, and give a short plan (scope in / out, files to touch, how each acceptance criterion will be shown) before editing.
