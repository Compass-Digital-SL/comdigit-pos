# CLAUDE.md — COMDIGIT POS

Compass Digital's configurable, offline-first POS and retail platform. One codebase serves every customer; a customer is delivered by **configuration** (template, modules, settings, branding), never custom code. Each customer has their **own database** (Compass "cell" server or their own cloud).

## 1. Workflow (one task per session, `T00`–`T46`; the repo is the memory)
1. Read: this file → `docs/plan/PROGRESS.md` → `docs/plan/tasks/Txx-*.md` → `docs/plan/handoffs/<dep>.md` for each `depends_on` → the task's "Read first" docs. Or run `/task Txx`.
2. **Never read `docs/plan/MASTER-PLAN.md` whole.** It is an index; open only the cited section file in `docs/plan/master/`.
3. Branch from an up-to-date `main`, using the task's `branch` front-matter field.
4. Only that task's scope. Out-of-scope finds go to the handoff's Follow-ups, not the code.
5. `pnpm verify:quiet` must pass (`pnpm verify` for full logs).
6. Update the manuals/architecture docs the task lists. Write `docs/plan/handoffs/Txx.md` (≤ 2 KB, `pnpm check:handoffs`; rules in PROGRESS.md) and set the status row.
7. Conventional Commit with the task id, push, open a PR from the template, run `/code-review`.

**Precedence:** MASTER-PLAN > `docs/adr/*` > `docs/architecture/*` > task file. **Never silently change a locked decision:** write a `Proposed` ADR amendment and tell the user.

## 2. Where things live
`docs/architecture/file-map.md` (routes, schema, auth, modules, UI, config, env).

## 3. Engineering rules (non-negotiable)
**Data**
- Money: integer minor units (`bigint`) + currency code (default LKR). **Never floats.** Quantities `numeric(14,3)`.
- IDs **UUIDv7** (client or server). `timestamptz` in UTC; display in tenant tz (default Asia/Colombo).
- Tenant tables: `tenant_id NOT NULL`, **FORCE ROW LEVEL SECURITY**, indexes lead with `tenant_id`. The API sets `app.tenant_id`/`app.user_id` via `SET LOCAL` per request transaction; the app role never has BYPASSRLS.
- **Ledgers are append-only** (stock per batch/serial, cash, customer credit, loyalty); balances derive from them.
- Never delete transactional data; archive master data (`archived_at`); a reversal is a new linked transaction.
- **Migrations are expand/contract only**, compatible with the previous API and POS clients one protocol version back (N-1).

**Code**
- Logic that must agree offline and online (totals, tax, discounts, loyalty, rounding, numbering, barcodes) lives in `packages/core`: pure TS, no IO, unit + property tested.
- Modules talk only via public service interfaces or outbox events; never another module's tables.
- Every API route declares in the registry: **permission, module, rate-limit class, Zod request + response schemas** (CI fails otherwise).
- Feature availability is checked in the API guard, UI nav and POS feature registry, all from `packages/modules` + the signed licence.
- **No customer-specific code** (no `if (tenant === …)`, branches or forks): use config, a template, a custom field, or a flagged generic module. Lint-enforced from T38.
- No hard-coded user-facing strings: `packages/i18n`.
- Desktop POS is **keyboard-first** (keymap registry); phone/tablet touch-first; every screen has 360 px, tablet and desktop layouts.
- Offline first unless the task says otherwise; `docs/architecture/sync-protocol.md` conflict rules are law.

**Security** (checklist: `docs/architecture/security.md`)
- Zod-validate all input and output; parameterised SQL only (Drizzle/`sql`).
- Never log secrets or personal data; extend pino redaction for new fields.
- No secrets in the repo or in synced config (`.env.example` only; gitleaks pre-commit + CI).
- New deps sparingly: check maintenance, licence, security; respect pnpm `minimumReleaseAge`.
- Sensitive actions (overrides, voids, reversals, refunds, over-limit discounts, no-sale, permission/licence changes, impersonation) write the audit log.

**Performance:** respect `docs/architecture/performance-budgets.md`; no N+1; hot paths indexed and `EXPLAIN`ed; long lists virtualised + paginated.
**Testing:** Vitest (fast-check for domain logic); integration on real Postgres 18 with isolation tests on every table; Playwright desktop + mobile; a bug fix adds a regression test.

## 4. Git and releases
- Trunk-based; squash-merge PRs; **no direct pushes to `main`** (team rule).
- Branch `feature|fix|chore/Txx[b]-slug` (CI checks). The `Txx` id is **required even for `chore`/CI branches** (`branch-name` fails without it); cross-cutting work with no task of its own uses the id of the task that enabled it or that it unblocks (e.g. `chore/T21-ci-hardening`) — same id in the commit.
- Commit `type(scope): summary Txx` (ADR-0015-A1). Scopes: `api, admin, pos, mobile, agent, fleet, core, db, ui, printing, infra, docs, ci`.
- release-please owns versions and CHANGELOG (channels `staging → beta → stable` + `security-only`); never hand-edit.

## 5. Environment and context hygiene (Windows)
- PowerShell is primary. The lean-ctx hook blocks `word(` and destructive verbs (`New-Item`): use Bash for `mkdir -p` and file plumbing.
- `lean-ctx allow playwright-cli` before using it. Docker provides local Postgres.
- Tools: lean-ctx (`ctx_*`) + built-ins. Load no connector or other MCP tool unless the user or task names it; no ToolSearch "to see what's there".
- Never read what `.claudeignore` lists (lockfiles, build output, evidence, spikes, `openapi.json`); `.claude/settings.json` denies them.
- Fast checks: `pnpm check <file>`, `pnpm --filter <pkg> exec vitest run <path>`, `pnpm --filter <pkg> typecheck`, `pnpm verify:affected`.
- Diffs: `git diff -- . ':(exclude)pnpm-lock.yaml'`. CI logs: `gh run view <id> --log-failed | tail -60`.

## 6. Definition of Done
The checklist in `.github/pull_request_template.md`, ticked in the PR.
