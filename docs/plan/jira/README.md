# Jira setup for COMDIGIT POS

The backlog lives in the task files (`docs/plan/tasks/`). Jira mirrors them for sprint planning and tracking. **The task file is the source of truth for scope and acceptance criteria.** If they differ, update the task file in a PR and regenerate the CSV.

## Option A: import the CSV (works today)
`jira-import.csv` is generated from the task files:
```
node scripts/plan/generate-jira-csv.mjs           # validate + regenerate the CSV
node scripts/plan/generate-jira-csv.mjs --check   # validate only
```
It contains **11 epics** (M1–M7, R2–R5) and **47 stories** (T00–T46, 305 story points). The stories are linked to their epics with `Issue Id` / `Parent Id`.

### 1. Create the project (Jira admin)
1. **Projects → Create project → Scrum.** Choose a **company-managed** project. It supports components, fix versions and the full CSV mapping.
2. Name it `COMDIGIT POS`, key **`CDPOS`**.
3. Board columns: **To Do → In Progress → In Review → QA → Done** (Project settings → Board → Columns; add statuses as needed).
4. Sprint length: **2 weeks**.

### 2. Create versions and components
- **Releases (Fix versions):** `v0.1`, `v0.2`, `v0.3`, `v0.4`, `v0.5`, `v0.6`, `v0.7`, `v1.0`, `v1.1`, `v1.2`, `v1.3`, `v1.4`.
- **Components:** `api`, `admin`, `pos-desktop`, `pos-mobile`, `agent`, `core`, `db`, `infra`, `docs`.
- Make sure the **Story Points** field is on the Story screen (Project settings → Issue types → Story).

### 3. Import
1. Go to **Settings (gear) → System → External System Import → CSV** (Jira admin), and upload `docs/plan/jira/jira-import.csv`.
2. Settings: **Project** = CDPOS; delimiter `,`; encoding UTF-8.
3. Map the columns:

| CSV column | Jira field |
|---|---|
| Issue Id | Issue Id |
| Parent Id | Parent Id |
| Issue Type | Issue Type |
| Summary | Summary |
| Epic Name | Epic Name |
| Fix Version | Fix Version/s |
| Component (all) | Component/s |
| Labels (all) | Labels |
| Story Points | Story Points |
| Description | Description |

4. Run the import, then check: 11 epics, 47 stories, 305 points; each story sits under its milestone epic.

### 4. Write the Jira keys back into the task files
1. In Jira, filter `project = CDPOS AND issuetype = Story` and export to CSV (current fields; must include *Issue key* and *Summary*).
2. Run the write-back script on the export, then commit the result on a branch:
```
node scripts/plan/write-back-jira-keys.mjs path/to/export.csv
```
3. Open a PR (`chore(docs): write Jira keys into task files`).

Sessions then replace `<jira>` in each task's `branch:` with that key (CLAUDE.md §1).

## Option B: let Claude create the issues
Authorise the **Atlassian** connector in Claude Code (`/mcp`) and create the empty CDPOS project (step 1–2 above). Then ask Claude to create the epics, versions, components and stories from the task files and write the keys back. The result is the same as Option A.

## Connect GitHub
1. Install **GitHub for Jira** (Atlassian Marketplace) and connect the `Compass-Digital-SL` org, selecting the `comdigit-pos` repo.
2. Branches (`feature/CDPOS-12-slug`), commits (`feat(api): … CDPOS-12`) and PRs then appear on the issue automatically.

## Conventions
- Epics = milestones/releases; stories = tasks; sub-tasks are optional (developer's choice).
- Points: S = 3, M = 5, L = 8.
- Labels: `security`, `performance`, `offline`, `hardware`, `compliance`, `mobile`, `module-<id>`, plus `task-Txx` and `comdigit-pos` (added by the generator).
- R2–R5 epics have no stories yet. Each release's planning task (`R2-00`, …) writes its task files, and the generator adds them.
