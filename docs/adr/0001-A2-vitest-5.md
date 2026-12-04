# ADR-0001-A2: Vitest 4 → Vitest 5
- **Status:** Accepted
- **Date:** 2026-12-04
- **Amends:** ADR-0001 (Tests row)

## Context
ADR-0001 named "Vitest 4" in the Tests row. At T01 (2026-12-04) the current
published major is **Vitest 5.1.2** (MIT). Vite is pinned at 8.x (ADR-0001 pins),
and Vitest 5 is the major aligned with Vite 8; Vitest 4 pairs with older Vite.

This is a **version pin within T01's mandate** ("pins exact versions here"), not
a switch to a pre-agreed fallback — same tool, current major — so it is recorded
as an accepted amendment rather than a proposal.

## Decision
Pin **Vitest 5** (`^5`). Keep fast-check 4 and Playwright 1 as the other test
tools (unchanged).

## Consequences
- Config/API is Vitest-5 shaped from T02's test preset (`packages/config`).
- No fallback defined for Vitest in ADR-0001; if 5 proves unstable we hold at the
  last good 5.x and raise a new amendment.
