<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 17. This session after approval (T00)
1. **Create the private repo** `Compass-Digital-SL/comdigit-pos` (squash-merge only, delete merged branches, Dependabot alerts on). Initialise `G:\Projects\COMDIGIT POS` and push `main`.
2. **Write the planning set:**
   - `CLAUDE.md`.
   - `docs/plan/MASTER-PLAN.md` (this plan), `ROADMAP.md`, `PROGRESS.md`, `TASK-PROMPT.md`.
   - **47 task files T00–T46**.
   - ADRs, one per locked decision (incl. hosting profiles, sync conflict rules, card and online payment flows, licence policy).
   - Architecture docs: overview, hosting and cells, data model, sync and conflicts, security/ASVS, incident response, DR, performance, hardware certification, modules and templates, keymap, regulatory.
   - Manual skeletons (customer, developer & delivery, support).
   - `.gitignore`, a proprietary `LICENSE`, and `README`.
3. **Task tracking:** tasks are tracked by task id in `docs/plan/` (the planned tracker was dropped by ADR-0015-A1).
4. **Commit and push.**

