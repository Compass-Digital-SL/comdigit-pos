---
description: Write the 2 KB handoff for the current task and update PROGRESS.md
argument-hint: Txx
---
Write `docs/plan/handoffs/$ARGUMENTS.md` for the task just finished, then set its status row in `docs/plan/PROGRESS.md`.

Format (≤ 2048 bytes; no "Built" list, the code and manuals hold that):

```
# $ARGUMENTS — <title> — <YYYY-MM-DD>
<one line: where the detail lives (manual chapter / code paths)>

## Decisions / deviations
- only what a later task could get wrong without knowing it

## Follow-ups
- only items a later task must act on (also add those to PROGRESS.md "Open follow-ups")

## How to test
- the commands, shortest form

## Next
<next task id and one line>
```

Run `pnpm check:handoffs`; if it fails, cut detail into `docs/manuals/developer/**` instead of the handoff.
