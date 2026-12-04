# Developer manual — 01. Local setup

How to get a COMDIGIT POS development machine from zero to `pnpm verify` green.

## Prerequisites

| Tool | Version | Why | Install |
|---|---|---|---|
| Node.js | **26 LTS** | Runtime for every app and tool (pinned in `.nvmrc` / `.node-version`) | [nodejs.org](https://nodejs.org) or `nvm install 26` |
| pnpm | **11.x** | Package manager + workspaces (`packageManager` in `package.json`) | `npm i -g pnpm@11` or Corepack |
| Docker | latest | Local Postgres 18, MinIO, Mailpit | [Docker Desktop](https://www.docker.com/products/docker-desktop/) |
| gitleaks | latest | Secret scan in the pre-commit hook | [gitleaks releases](https://github.com/gitleaks/gitleaks/releases) — put the binary on your `PATH` |

Windows is the primary dev OS; PowerShell is the primary shell. Git Bash is used
for POSIX plumbing (`mkdir -p`, shell scripts). Tauri desktop builds additionally
need **Rust 1.100+** and the **MSVC C++ Build Tools** (see the T01 handoff) — only
required once POS native work starts.

## First-time setup

```bash
git clone <repo-url> comdigit-pos
cd comdigit-pos
pnpm install          # also installs git hooks via the `prepare` script
cp .env.example .env  # local-dev values only; never commit .env
```

`pnpm install` is hardened (ADR-0016):

- **`minimumReleaseAge: 10080`** — only dependency versions published ≥ 7 days ago
  are installed, so a freshly compromised release is not pulled in immediately.
- **`allowBuilds` allowlist** — dependency install scripts are blocked by default.
  A package runs its install script only if listed with `true` in
  `pnpm-workspace.yaml`. (This is the ADR-0016 `onlyBuiltDependencies` control;
  pnpm 11 renamed the mechanism to `allowBuilds`.)
- **`strictPeerDependencies: true`** — a missing/incompatible peer fails the install.

## Day-to-day

```bash
pnpm verify              # lint + boundaries + typecheck + unit tests + build (the gate)
pnpm test                # unit tests only (Vitest, via Turbo)
pnpm lint                # Biome check (whole repo)
pnpm lint:fix            # Biome check --write
pnpm boundaries          # dependency-cruiser module-boundary lint
pnpm --filter @comdigit/core test   # one package
```

## Local services

```bash
docker compose -f docker-compose.dev.yml up -d
```

| Service | Port | Notes |
|---|---|---|
| Postgres 18 | 5432 | user/pw `postgres`; db `comdigit_dev`. Volume mounts `/var/lib/postgresql` (v18 stores data in a major-version subdir — mounting `.../data` makes the container exit on boot). |
| MinIO (S3) | 9000 (API), 9001 (console) | root `comdigit-dev` / `comdigit-dev-secret` |
| Mailpit | 1025 (SMTP), 8025 (web) | catches all outbound dev email |

```bash
docker compose -f docker-compose.dev.yml down         # stop
docker compose -f docker-compose.dev.yml down -v       # stop + wipe data
```

## Git hooks (installed automatically by `pnpm install`)

- **pre-commit** — Biome check on staged files; `gitleaks protect --staged`.
- **commit-msg** — commitlint: Conventional Commits **and** a Jira key (`CDPOS-123`)
  or task id (`T02`) in the subject or footer.
- **pre-push** — `pnpm verify`.

If a hook is skipped or misbehaves, re-run `pnpm install` (it runs `lefthook install`).
The `gitleaks` hook needs the `gitleaks` binary on your `PATH`; install it before
your first commit.

## Troubleshooting

- **`ERR_PNPM_IGNORED_BUILDS`** — a dependency wants to run an install script but is
  not allowlisted. If you trust it, add it to `allowBuilds` in `pnpm-workspace.yaml`
  with `true` (or `false` to record that it is intentionally skipped).
- **Typecheck can't find `node:` builtins** — add `@types/node` to that package and
  `"types": ["node"]` to its `tsconfig.json`.
- **Postgres container exits immediately** — ensure the volume mounts
  `/var/lib/postgresql`, not `/var/lib/postgresql/data`.
