# Security baseline: OWASP ASVS 5 Level 2 checklist

Every task updates the rows it touches: set **Status** (`todo` / `partial` / `done`) and **Evidence** (test name, file or PR). T43 audits the whole list. See ADR-0016.

## V1–V2 Architecture, design, threat model
| Item | Owner task | Status | Evidence |
|---|---|---|---|
| Threat model (STRIDE) for API, POS sync, agent, fleet, printing plugin | T43 | todo | |
| Trust boundaries documented (overview.md) | T05 | done | Request flow in `overview.md`; `docs/manuals/developer/05-api-modules-and-routes.md` (per-route pipeline) |
| Module boundary lint (no cross-module table access) | T02/T05 | done | `.dependency-cruiser.cjs` `no-cross-module-internals`; `apps/api/src/modules/example` imports only via each module's `index.ts` |

## Authentication
| Item | Owner | Status | Evidence |
|---|---|---|---|
| argon2id password hashing (memory ≥ 19 MiB, t ≥ 2) | T07 | todo | |
| Password policy: length ≥ 10, breached-password check (k-anonymity, optional offline list) | T07 | todo | |
| TOTP 2FA, **required** for Owner/Admin/Platform | T07/T12 | todo | |
| Email verification and reset tokens: single use, ≤ 30 min, hashed at rest | T07 | todo | |
| Login rate limit + progressive lockout; no user enumeration | T07 | todo | |
| Device credentials: rotating refresh, 15-min access tokens, revocable | T20 | todo | |
| POS PIN: per-device salted argon2id, lockout after 5 tries, PIN never synced in clear | T20/T21 | todo | |

## Session management
| Item | Owner | Status | Evidence |
|---|---|---|---|
| Cookies `HttpOnly; Secure; SameSite=Lax` (Strict for platform) | T07 | todo | |
| Idle timeout and absolute timeout; logout revokes server-side | T07 | todo | |
| Session list + "sign out everywhere"; revoke on password change | T07/T12 | todo | |
| CSRF protection on cookie-authenticated mutations | T05/T07 | partial | `@fastify/csrf-protection` + signed cookie registered in `apps/api/src/plugins/security.ts`; cookie routes opt in at T07 |

## Access control
| Item | Owner | Status | Evidence |
|---|---|---|---|
| Every route declares permission + module (CI check) | T05/T09 | todo | |
| Deny by default; location scoping enforced in services | T09 | todo | |
| Manager override tokens: single use, scoped to one action, 60 s TTL, audited | T09 | todo | |
| RLS FORCE on every tenant table; generated isolation tests | T04 | done | `packages/db` `tenantTable()` + `applyTenantPolicies` (FORCE RLS, `NULLIF` policy); generated suite `src/isolation.integration.test.ts` (introspects every `tenant_id` table: cross-tenant select/update/delete = 0 rows, cross-tenant insert rejected, no-RLS table fails) |
| Separate DB + role per customer; cross-DB connection tests | T04/T06 | partial | T04: `createCustomerDatabase` (DB + `migrator_`/`app_`/`readonly_` roles, CONNECT revoked from PUBLIC); tests prove `app_a` cannot connect to `db_b`, app role has no BYPASSRLS/DDL. T06: `infra/compose/pg_hba.conf.template` restricts each role to its own DB (agent inserts per-customer rows); live multi-customer cross-DB test on a cell = T39 |
| Support impersonation: consent, time-boxed, banner, audited | T12 | todo | |

## Validation, encoding, injection
| Item | Owner | Status | Evidence |
|---|---|---|---|
| Zod validation on all inputs (body, query, params, headers used) | T05 | done | `fastify-type-provider-zod` validator compiler; every route declares `body`/`query`/`params`; `app.integration.test.ts` (422 on bad body) |
| Response schema validation (no data leaks) | T05 | done | serializer compiler; `response-validation.test.ts` (extra field stripped) + `app.integration.test.ts` (no tenant_id/row_version leak) |
| Parameterised SQL only (Drizzle / `sql` template); Semgrep rule bans raw string SQL | T03/T05 | partial | `.semgrep/comdigit.yml` rule `no-raw-string-sql` + fixtures; CI `semgrep` job (T03). API uses postgres.js tagged templates only (no string SQL) in T05 |
| File uploads: type sniffing, size limits, image re-encode, no SVG execution | T13 | todo | |
| Import files (CSV/XLSX): formula-injection safe on export | T16/T35 | todo | |

## Web and API hardening
| Item | Owner | Status | Evidence |
|---|---|---|---|
| Strict CSP (nonce-based) for admin, fleet, PWA; Tauri CSP | T11/T21 | todo | |
| CORS allowlist per instance | T05 | done | `@fastify/cors` exact-origin allowlist (`CORS_ORIGINS`; empty = same-origin only) in `apps/api/src/plugins/security.ts` |
| Security headers (HSTS, XCTO, Referrer-Policy, Permissions-Policy, frame-ancestors) | T05/T11 | partial | `@fastify/helmet` (CSP `default-src 'none'`, HSTS, no-referrer, frame-ancestors none) on the API; nonce CSP for web apps = T11 |
| Rate-limit classes (auth, write, read, sync, public) | T05 | done | `apps/api/src/registry/rate-classes.ts` + `plugins/rate-limit.ts`; each route declares a `rateClass`; 429 is problem+json |
| RFC 9457 errors with no stack traces in production | T05 | done | `apps/api/src/errors.ts` (problem+json; generic detail in prod); `errors.test.ts` + `app.integration.test.ts` (404/401/403/409) |
| Cloudflare WAF managed rules; TLS Full (strict); origin locked to Cloudflare IPs | T06 | partial | Blueprint: `infra/cloud-init/cell.yaml` (ufw deny-inbound except 22/443), `infra/compose/Caddyfile.template` (`trusted_proxies cloudflare`, Origin CA), `infra/README.md` origin-lock steps. Live enforcement needs the Cloudflare account/WAF (T06 prereq) |

## Data protection and privacy
| Item | Owner | Status | Evidence |
|---|---|---|---|
| pino redaction paths for secrets and personal data | T05 | done | `apps/api/src/logger.ts` `REDACT_PATHS` (authorization, cookies, password, pin, token, phone, email); `logger.test.ts` |
| Sentry PII scrubbing (server + client + Tauri) | T41 | todo | |
| Backups encrypted (WAL-G libsodium, dumps) | T06 | partial | `infra/walg` (WAL-G `WALG_LIBSODIUM_KEY`, encrypted `pg_dump` in `dump-all.sh`), `compose.cell.yml` continuous archive + nightly dumps. Live run to R2 needs the R2 account (T06 prereq) |
| PDPA tools: export, rectify, delete-or-anonymise, consent flags, retention | T31/T43 | todo | |
| Diagnostics bundle redacts personal data; uploaded with consent | T40 | todo | |
| Phone POS: OS lock required where detectable; remote wipe | T28 | todo | |

## Logging and audit
| Item | Owner | Status | Evidence |
|---|---|---|---|
| Append-only audit log (UPDATE/DELETE revoked) for sensitive actions | T09 | todo | |
| Audit coverage: overrides, voids, reversals, refunds, discount over limit, no-sale, price override, permission/licence changes, impersonation, data export | T09+ | todo | |
| Security events alert (lockouts, override spikes, revoked device contact) | T41 | todo | |

## Secrets and configuration
| Item | Owner | Status | Evidence |
|---|---|---|---|
| No secrets in repo; gitleaks pre-commit + CI | T02/T03 | done | pre-commit hook in `lefthook.yml`; CI `gitleaks` job scans full history (`.github/workflows/ci.yml`) |
| Per-customer secrets generated at provisioning; stored root-only on the server | T06 | done | `apps/agent/src/secrets.ts` (`generateCustomerSecrets` CSPRNG) + `commands.ts` writes `.env` mode 0600; `secrets.test.ts` (independence, URL-safe, no migrator leak) |
| Licence and release signing keys offline; never in CI | T06/T10 | partial | Release: staging signed with a dedicated `STAGING_RELEASE_SIGNING_KEY` secret (lower trust); beta/stable/security-only signed offline (release.yml, T03). Agent embeds only the public key (`AGENT_RELEASE_PUBLIC_KEY`); `bundle.yml` signing step guarded. Licence keys = T10 |
| Containers run as non-root, read-only rootfs where possible | T05/T06 | partial | `apps/api/Dockerfile` + `apps/agent/Dockerfile` run as `node` (non-root); `infra/compose/customer.compose.template.yml` api `read_only: true` + tmpfs, `cap_drop: ALL`, `no-new-privileges`. Trivy image scan wired in `.github/workflows/bundle.yml` (fail HIGH/CRITICAL). Prod-only prune of the images = follow-up |

## Supply chain
| Item | Owner | Status | Evidence |
|---|---|---|---|
| pnpm `minimumReleaseAge` (7 days), install-script allowlist (`allowBuilds`, pnpm 11's renamed `onlyBuiltDependencies`), `strictPeerDependencies`, committed lockfile | T02 | done | `pnpm-workspace.yaml`; `--frozen-lockfile` enforced in CI (T03) |
| Module boundaries enforced by dependency-cruiser (`pnpm run boundaries`) | T02 | done | `.dependency-cruiser.cjs`; fixture + planted-violation tests |
| osv-scanner, Semgrep CE, Trivy in CI; fail on high/critical | T03 | done | CI jobs `osv-scanner`, `semgrep`, `trivy` (fail on HIGH/CRITICAL). Trivy = fs/secret/misconfig now; image scan with T06 |
| Renovate grouping; majors reviewed manually | T03 | done | `renovate.json`: grouped non-major, majors need dashboard approval, 7-day minimumReleaseAge, security alerts bypass age |
| Signed release bundles verified by the agent | T06 | done | `apps/agent/src/signing.ts` (Ed25519 verify, `verifyOrThrow`) + `release-store.ts` (`fetchVerifiedManifest` verifies before parse) + `manifest.ts` (expand-only enforced); `signing.test.ts`, `release-store.test.ts` (tampered manifest/wrong key/bad length refused) |
| Signed Windows installer and Android AAB | T21/T28/T46 | todo | |

## Assurance
| Item | Owner | Status | Evidence |
|---|---|---|---|
| claude-security scan at each milestone end; findings triaged | each milestone | todo | |
| Incident response plan + tabletop | T43 | todo | |
| External review of findings before v1.0 (optional, if budget) | T43 | todo | |
