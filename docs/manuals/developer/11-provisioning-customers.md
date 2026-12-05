# Provisioning customers (developer manual)

How a customer gets a running instance on a cell, and how the instance agent
(`apps/agent`) manages it. Built in T06 (agent v0). See ADR-0003 (database per
customer), ADR-0004 (signed pull updates), and `infra/README.md` (the blueprint).

## The model

One blueprint runs a **cell** of 1..N customers (a self-owned server is a cell of
one). Every customer has its own Postgres database and login role, and its own
API/worker container holding only that customer's credentials. The agent is
**outbound-only**: it pulls signed releases and applies them; no inbound port is
opened for updates.

## The agent CLI

```
comdigit-agent update                    # update the cell to the channel's current signed release
comdigit-agent provision     <slug>      # create a new customer on this cell
comdigit-agent deprovision   <slug>      # stop a customer, take a final export
comdigit-agent backup        <slug>      # on-demand backup (WAL-G base + encrypted dump)
comdigit-agent restore       <slug> <id> # restore one customer from a named dump
comdigit-agent rotate-secret <slug>      # rotate a customer's generated secrets
```

Config is read from the environment (`AGENT_*`, see `apps/agent/src/config.ts`
and `infra/compose/agent.env.example`); a bad environment fails fast. The channel
**public key** is embedded via `AGENT_RELEASE_PUBLIC_KEY`; the private key is
never shipped to an agent.

## What `provision <slug>` does (ADR-0003 isolation)

1. Create roles `migrator_<slug>`, `app_<slug>`, `readonly_<slug>`.
2. Create `db_<slug>` owned by the migrator role; `REVOKE CONNECT … FROM PUBLIC`
   and grant CONNECT only to those three roles.
3. Generate per-customer secrets (CSPRNG) and write a root-only `.env` (0600) —
   the app-role connection string plus the session/CSRF secrets.
4. Run **expand-only** migrations as the migrator role.
5. Write the customer's compose stack and add the Caddy site route (reload).
6. Start the containers and health-check (`/readyz`).

A slug must match `^[a-z][a-z0-9-]{1,38}[a-z0-9]$`. Secrets are generated on the
box, stored root-only, and sealed-exported to the ops vault — never in the repo
or CI (security.md).

## Updates and rollback (ADR-0004)

`update` pulls the channel manifest, **verifies its Ed25519 signature**, honours
the channel **freeze** flag, and for each customer runs the update state machine:

```
pre-update backup → load images by digest → migrate (expand) → swap → health
   ↳ on failure: restore container (swap/health) or restore DB (migrate) → report
```

Because migrations are expand/contract (ADR-0015), the previous image always runs
against the newer schema, so a container rollback is safe. The control flow lives
in `apps/agent/src/update/state-machine.ts` and is unit-tested exhaustively
(happy path, abort-before-change, DB restore on migrate failure, container
restore on swap/health failure, and a loud `rollback-failed` when a compensation
itself fails).

## Signed releases (where they come from)

`main` → `.github/workflows/bundle.yml` builds the images, scans them (Trivy),
writes the manifest (`scripts/release/make-manifest.mjs`), signs it with the
staging key, and uploads the manifest + bundles to the `staging` channel in R2.
The staging cell's agent then updates itself. Beta/stable/security-only are
tag-driven (release.yml, T03) and signed from an offline key.

## Deprovision

`deprovision <slug>` stops the customer's containers and takes a **final export**
for data portability (ADR-0003). It never drops the database — transactional data
is never deleted (CLAUDE.md); archival/erasure is a separate, audited action.
