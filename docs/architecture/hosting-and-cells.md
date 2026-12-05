# Hosting, cells and provisioning

See ADR-0003 (database per customer) and ADR-0004 (agent). One blueprint covers both hosting options: a **self-owned server is a cell with one customer**.

> **Built in T06 (agent v0).** The blueprint is in `infra/` (cloud-init, compose
> templates, Caddy, WAL-G, pg_hba) and the instance agent in `apps/agent`
> (`provision`/`deprovision`/`update`/`backup`/`restore`/`rotate-secret`, signed
> update with rollback). Bringing a cell live needs the external accounts in the
> T06 task prerequisites (Cloudflare, a VPS provider, a domain, an offline signing
> key); see `infra/README.md`. Signing uses a lower-trust **staging** key (a repo
> secret, for the every-merge staging channel) and an **offline** key for
> beta/stable/security-only (ADR-0015).

## Cell layout (Docker Compose, Ubuntu LTS)
| Service | Count | Notes |
|---|---|---|
| `caddy` | 1 | Per-customer hostnames (`<slug>.pos.<domain>` or the customer's own domain); automatic TLS; Cloudflare in front (Full strict). |
| `admin` | 1 | Shared Next.js container; resolves the customer from the hostname and calls that customer's API. |
| `api-<slug>` | 1 per customer | Same image, role `api`; holds **only** that customer's DB credentials. |
| `worker-<slug>` | 1 per customer | Same image, role `worker`. On small cells it can merge with the api process (`ROLE=api,worker`). |
| `postgres` | 1 | PostgreSQL 18 cluster: one database + one login role per customer. |
| `walg` | 1 | Continuous WAL archive + base backups to R2; nightly per-DB `pg_dump`. |
| `agent` | 1 | Instance agent managing every customer on the cell. |

## Isolation inside a cell
1. **Database per customer** `db_<slug>`, owned by `migrator_<slug>`. The app connects as `app_<slug>` (no BYPASSRLS, no DDL). Reports use `readonly_<slug>`.
2. `REVOKE CONNECT ON DATABASE … FROM PUBLIC`; each role may connect only to its own DB. `pg_hba.conf` restricts by role + database.
3. A separate API process per customer with its own secrets (DB password, session secret, licence file).
4. **RLS (FORCE)** on `tenant_id` inside each database: the second layer, and the mechanism for multi-tenant DBs (demo cell, franchise).
5. Generated tests (T04): cross-database connection attempts must fail; cross-tenant reads/writes inside a multi-tenant DB must fail.

## Capacity guide
| Server | Customers | Approx. cost |
|---|---|---|
| 2 GB / 1 vCPU | 1 small customer (self-owned) | ~$12/mo |
| 4 GB / 2 vCPU | 1 multi-location customer (self-owned) | ~$24/mo |
| 8 GB / 4 vCPU | ~25 small customers (Compass cell) | ~$48/mo → ~$2 per customer |

**Postgres tuning:** `shared_buffers` 25% RAM, `max_connections` sized for the per-customer pools (default pool 5 per API process). PgBouncer is added to a cell when connection count requires it (decided in T42).

## Provisioning a customer (T38 wizard drives these steps)
1. **Fleet console:** create the customer, choose the hosting option, cell, template, licence (modules, limits, service period end), update channel and maintenance window.
2. The agent receives a `provision` instruction:
   1. Create the roles.
   2. Create the DB.
   3. Run migrations.
   4. Apply RLS.
   5. Seed the template configuration (YAML).
   6. Generate secrets.
   7. Write the API compose fragment.
   8. Add the Caddy route.
   9. Start the containers.
   10. Run the health check.
   11. Register the backup schedule.
3. Create the first Owner invitation (email).
4. **Self-owned:** the customer creates the VPS from our cloud-init (hardening, Docker, agent bootstrap with a one-time enrolment token) and steps 1–3 run on it.

## Update flow (agent)
`poll manifest (channel) → verify Ed25519 signature → for each customer in its maintenance window: pre-update backup → pull images by digest → migrate (expand) → swap container → health check → on failure: restore container + (if needed) DB → report`.
- **Channel freeze:** the fleet console sets a freeze flag in the manifest; agents stop at the current version.
- **Contract migrations** (dropping old columns) ship one release later, once no N-1 client remains.

## Compass ops
- **Release store:** R2 bucket with signed manifests per channel and signed image bundles (`docker save` tarballs, digest-pinned). Versioning enabled.
- **Fleet console:** its own small Postgres (nightly dump to R2).
- **Staging cell:** updated on every merge. **Demo cell:** training tenants in one multi-tenant DB.
