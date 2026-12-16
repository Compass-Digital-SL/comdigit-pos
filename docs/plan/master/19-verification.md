<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 19. Verification
- **T00:**
  - The private repo exists with all docs on `main`.
  - Each task file has acceptance criteria and a task id.
- **Every task:** `pnpm verify` green locally and in CI; acceptance criteria listed in the PR; mobile layouts checked; manuals and PROGRESS updated.
- **Each milestone:** the staging cell updated through the agent, Playwright smoke (desktop and mobile), a claude-security scan, and the applicable performance and resilience checks.
- **v1.0:** the R1 exit criteria, documented in the T46 report.
