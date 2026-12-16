# Developer manual — 03. Coding standards

The non-negotiable rules live in [`CLAUDE.md`](../../../CLAUDE.md) §3. This page is
the practical, tooling-oriented companion: how the monorepo is laid out and how the
standards are enforced in code.

## Workspace layout

```
apps/        api · admin · pos · agent · fleet · docs     (deployables)
packages/    core · contracts · db · modules · sdk · ui · printing · i18n · config   (libraries)
```

Every workspace package is `@comdigit/<name>`, `private`, ESM (`"type": "module"`),
and builds with `tsc` to `dist/`. Each has a `typecheck`, `test` and `build` script
that Turbo orchestrates.

- **Apps** may depend on packages. **Packages must never depend on apps.**
- **`packages/core`** is pure domain logic: no Node IO, no network, no DB. Money as
  integer minor units, UUIDv7, UTC timestamps — exhaustively unit/property tested.
- **API modules** (`apps/api/src/modules/*`) talk only through each other's public
  `index.ts`, never another module's internals or tables (ADR-0002).

These boundaries are enforced by `.dependency-cruiser.cjs` (`pnpm run boundaries`),
part of `pnpm verify`.

## Shared presets (`packages/config`)

| Preset | File | Consumed via |
|---|---|---|
| TypeScript | `tsconfig.base.json` | `"extends": "../../packages/config/tsconfig.base.json"` |
| Biome | `biome.json` | root `biome.json` `"extends"` |
| Vitest | `vitest.base.mjs` | each `vitest.config.ts` via `mergeConfig` |

The TS base is **strict** (`strict`, `noUncheckedIndexedAccess`,
`exactOptionalPropertyTypes`, `verbatimModuleSyntax`, `isolatedModules`,
`NodeNext`). Because resolution is `NodeNext`, **import relative paths with a `.js`
extension** (`import { x } from "./thing.js"`), even from `.ts` sources.

## Toolchain

| Concern | Tool | Command |
|---|---|---|
| Lint + format | Biome 2 | `pnpm lint` / `pnpm lint:fix` |
| Types | TypeScript 7 (native compiler) | `pnpm typecheck` |
| Unit tests | Vitest 5 | `pnpm test` |
| Property tests | fast-check 4 | (in `packages/core`) |
| Module boundaries | dependency-cruiser 18 | `pnpm boundaries` |
| Handoff size (≤ 2 KB) | `scripts/check-handoffs.mjs` | `pnpm check:handoffs` |

Fast, targeted checks (prefer these while iterating; run `pnpm verify` before pushing):

| Check | Command |
|---|---|
| Everything, errors only | `pnpm verify:quiet` |
| Only packages changed vs `main` | `pnpm verify:affected` |
| Lint/format some files | `pnpm check <file…>` |
| One test file | `pnpm --filter <pkg> exec vitest run <path>` |
| One package's types | `pnpm --filter <pkg> typecheck` |

> **TypeScript 7 note:** dependency-cruiser 18 does not support the TS 7.0 native
> compiler API (it needs `<7.0 || >=7.1`). The boundary lint therefore parses with
> **swc** (`parser: "swc"`, `@swc/core`), independent of the pinned `typescript`
> version. Revisit when dependency-cruiser supports TS 7.0.

## Commits

Conventional Commits with a task reference (CLAUDE.md §4), enforced by commitlint:

```
<type>(<scope>): <subject> T13
```

- **type:** feat, fix, chore, docs, refactor, test, build, ci, perf, …
- **scope** (one of): `api, admin, pos, mobile, agent, fleet, core, db, ui, printing, infra, docs, ci`
- **task reference** (required somewhere in subject/body/footer): a task id
  `T\d\d`, optionally with a `b` suffix (`T11b`).

A commit missing the task reference, or using an unknown scope, is rejected by the
`commit-msg` hook.

## Definition of done

The checklist in [`.github/pull_request_template.md`](../../../.github/pull_request_template.md).
The machine-checkable core is **`pnpm verify` green**, locally and in CI.
