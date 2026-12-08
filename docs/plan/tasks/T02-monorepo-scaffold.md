---
id: T02
title: Monorepo scaffold and toolchain
milestone: M1
fix_version: v0.1
size: M
components: [infra]
labels: [tooling, security]
depends_on: [T01]
prerequisites: []
branch: chore/T02-monorepo-scaffold
---
# T02 — Monorepo scaffold and toolchain

## Goal
Create the pnpm + Turborepo monorepo with the exact versions locked in T01, shared configs, and the developer guard rails, so every later task starts from `pnpm install && pnpm verify`.

## Read first
- CLAUDE.md §2–§5
- docs/adr/0001 (final pins), 0002, 0015, 0016

## Scope
**In:**
- Root workspace.
- Skeleton packages and apps from CLAUDE.md §2 (each builds and has one passing test).
- Shared configs in `packages/config`: tsconfig, Biome, Vitest presets.
- Runtime pins: `.nvmrc`/`.node-version`, `packageManager`, `engines`.
- pnpm security settings.
- lefthook + commitlint.
- The `pnpm verify` script and the module boundary lint.
- `.env.example`.
- `docker-compose.dev.yml` (Postgres 18, MinIO, Mailpit).

**Out:** CI workflows (T03), DB schema (T04), API code (T05).

## Deliverables
- `pnpm-workspace.yaml` with `minimumReleaseAge` (≥ 7 days), `onlyBuiltDependencies` allowlist, strict peer deps; a committed lockfile.
- `turbo.json` pipelines: `build`, `lint`, `typecheck`, `test`, `test:integration`, `e2e`.
- `pnpm verify` = lint + typecheck + unit tests + build for affected packages.
- lefthook:
  - pre-commit: Biome check on staged files, gitleaks protect.
  - commit-msg: commitlint with Conventional Commits, requiring a task id (`T\d\d`, optional `b` suffix) in the subject, body or footer.
  - pre-push: `pnpm verify`.
- Boundary lint: dependency-cruiser (or equivalent) rules. Apps may import packages; packages never import apps; `packages/core` has no IO dependencies; API modules can't import each other's internals.
- `spikes/` removed (or moved to `docs/plan/spikes/`).

## Acceptance criteria
- [ ] Fresh clone: `pnpm install && pnpm verify` succeeds on Windows (PowerShell) and Linux.
- [ ] Each app and package has a placeholder test that runs in Vitest.
- [ ] A commit without a task id is rejected by commit-msg.
- [ ] A staged fake secret is blocked by gitleaks pre-commit.
- [ ] A package with an install script not on the allowlist doesn't run its script.
- [ ] Importing `apps/*` from `packages/*`, or a Node IO module in `packages/core`, fails the boundary lint.
- [ ] `docker compose -f docker-compose.dev.yml up` starts Postgres 18, MinIO and Mailpit.

## Tests
- Placeholder unit tests; one boundary-lint fixture test.

## Docs to update
- docs/manuals/developer/01-local-setup.md (create)
- docs/manuals/developer/03-coding-standards.md (create)
- docs/architecture/security.md (supply-chain rows)
