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
| argon2id password hashing (memory ≥ 19 MiB, t ≥ 2) | T07 | done | `apps/api/src/modules/identity/argon2.ts` `ARGON2ID_OPTIONS` (memoryCost 19456 KiB, timeCost 2, parallelism 1, Argon2id); wired into Better Auth `emailAndPassword.password`; `argon2.test.ts` asserts `$argon2id$` PHC + verify |
| Password policy: length ≥ 10, breached-password check (k-anonymity, optional offline list) | T07 | done | min length via `AUTH_MIN_PASSWORD_LENGTH` (≥ 10, default 10); HIBP k-anonymity via Better Auth `haveIBeenPwned` plugin, toggled by `AUTH_BREACHED_PASSWORD_CHECK` (off for offline installs) — `apps/api/src/modules/identity/auth.ts` |
| TOTP 2FA, **required** for Owner/Admin/Platform | T07/T12 | done | T07: TOTP enrol/verify + encrypted recovery codes via Better Auth `twoFactor` plugin. T12: per-role **enforcement** in `register-routes.ts` — when `auth.require2fa` is set, a platform admin or a holder of `roles.manage` (Owner/Admin) whose `two_factor_enabled` is false is blocked from every non-self-service route with `403 two_factor_required`, so they must set up 2FA before using the app (self-service + the Better Auth setup flow stay open). `users.integration.test.ts` (owner without 2FA blocked on `/users`, allowed on `/me/permissions`) |
| Email verification and reset tokens: single use, ≤ 30 min, hashed at rest | T07 | done | `tokens.ts` TTL constants (30 min); Better Auth `verification.storeIdentifier:"hashed"`, `resetPasswordTokenExpiresIn`/`emailVerification.expiresIn` = 30 min; reset token single-use + replay→400 proven in `identity.integration.test.ts` |
| Login rate limit + progressive lockout; no user enumeration | T07 | done | Better Auth in-memory rate limiter, `/sign-in/email` 10/60s → 429 (lockout proven in `identity.integration.test.ts`); wrong-password and unknown-email return identical status/body (no enumeration). **Follow-up:** limiter is in-memory (per-process); persistent/shared store is a later task |
| Device credentials: rotating refresh, 15-min access tokens, revocable | T20 | done | `apps/api/src/modules/sync/tokens.ts` + `service.ts`: the 90-day refresh token is stored only as SHA-256 (`device_credentials.refresh_token_hash`); the 15-min access token is an HMAC-signed compact token (keyed on the server secret), never stored. Rotation overwrites the hash, invalidating the previous refresh token; revoke → `410` + wipe after one final push. Pairing codes are stored hashed (`pairing_codes.code_hash`), 10-min TTL, consumed atomically. Proven in `sync.integration.test.ts` (hash-at-rest, rotation invalidation, revoke→push-once→wipe→410) |
| POS PIN: per-device salted argon2id, lockout after 5 tries, PIN never synced in clear | T21 | todo | Per-device argon2id PIN hashing and delivery over the `staff` pull scope lands with the POS client (T21); the `staff` pull scope and framework exist in T20 (`modules/sync/service.ts`) |

## Session management
| Item | Owner | Status | Evidence |
|---|---|---|---|
| Cookies `HttpOnly; Secure; SameSite=Lax` (Strict for platform) | T07 | done | Better Auth session cookies are HttpOnly + SameSite=Lax; Secure in production (`useSecureCookies`) — `apps/api/src/modules/identity/auth.ts` |
| Idle timeout and absolute timeout; logout revokes server-side | T07 | done | idle via session `expiresIn` = `SESSION_IDLE_TIMEOUT` (8h), rolling `updateAge` = `SESSION_REFRESH_AGE` (1h); absolute cap enforced against `session.createdAt` vs `SESSION_ABSOLUTE_TIMEOUT` (12h) in `apps/api/src/context.ts`; sign-out revokes the server session |
| Session list + "sign out everywhere"; revoke on password change | T07/T12 | done | `GET /identity/sessions`, `POST /identity/sessions/revoke` (one token or all others) in `apps/api/src/modules/identity/routes.ts`; `revokeSessionsOnPasswordReset:true` + password-change-revokes-others proven in `identity.integration.test.ts` |
| CSRF protection on cookie-authenticated mutations | T05/T07 | partial | `@fastify/csrf-protection` + signed cookie registered in `apps/api/src/plugins/security.ts`; cookie routes opt in at T07 |

## Access control
| Item | Owner | Status | Evidence |
|---|---|---|---|
| Every route declares permission + module (CI check) | T05/T09 | done | `routes:check` enforces `module`/`permission`/`rateClass`/schemas per route; `apps/api/src/routes.permissions.test.ts` enumerates the registry and asserts every `permission` is a governed key in the `@comdigit/modules` catalogue |
| Every route needs a verified session unless declared `public` | T07/T09 | done | `resolveIdentity` (`apps/api/src/context.ts`) takes the user only from the Better Auth session and answers 401 before the body is read; the guard also refuses a request with no user. `RouteDef.public` marks exceptions: `POST /invitations/accept` (the emailed token is the credential) and the `/sync/v1/*` device endpoints (T20), which authenticate with a device credential — pairing code, refresh token or Bearer access token — verified inside the handler rather than a staff session. Outside the registry: `/healthz`, `/readyz` and Better Auth's `/api/auth/*`. `require-session.integration.test.ts` calls every registry route without a session in production and test mode and pins the public list. Tests name a caller through `buildApp`'s `testIdentity`, which production refuses |
| Deny by default; location scoping enforced | T09 | done | `enforcePermission` (`apps/api/src/plugins/permission-guard.ts`): a non-self route denies unless the resolved set holds its permission. Effective set resolved per request in `TenantDatabase.resolveAccess` from `role_assignments`→`role_permissions`, filtered to all-location + the request location. `access.integration.test.ts` (role×route matrix, no-role member denied, MAIN-scoped cashier denied at BR01). Locations in the body, query and path, records found by id, and lists are held to the same limit through `apps/api/src/location-scope.ts`; `location-scope.integration.test.ts` covers each location-taking route and `location-fields.test.ts` fails on a location field nothing checks |
| Manager override tokens: single use, scoped to one action, 60 s TTL, audited | T09 | done | `apps/api/src/modules/access/service.ts` (`requestOverride`/`consumeOverride`): random token, only its SHA-256 stored, bound to action + context hash, 60 s expiry, atomic single-use UPDATE; both steps `audit.record`ed. `access.integration.test.ts` (reuse/wrong-action/expiry all 403; use audited with requester + approver) |
| RLS FORCE on every tenant table; generated isolation tests | T04 | done | `packages/db` `tenantTable()` + `applyTenantPolicies` (FORCE RLS, `NULLIF` policy); generated suite `src/isolation.integration.test.ts` (introspects every `tenant_id` table: cross-tenant select/update/delete = 0 rows, cross-tenant insert rejected, no-RLS table fails) |
| Separate DB + role per customer; cross-DB connection tests | T04/T06 | partial | T04: `createCustomerDatabase` (DB + `migrator_`/`app_`/`readonly_` roles, CONNECT revoked from PUBLIC); tests prove `app_a` cannot connect to `db_b`, app role has no BYPASSRLS/DDL. T06: `infra/compose/pg_hba.conf.template` restricts each role to its own DB (agent inserts per-customer rows); live multi-customer cross-DB test on a cell = T39 |
| Support impersonation: consent, time-boxed, banner, audited | T12 | done | `apps/api/src/modules/impersonation/` + `db.resolveImpersonation`: a tenant owner/admin grants consent (≤ 4 h, `GrantConsentBody` Zod-capped at 240 min); only a `platform_admin` (non-assignable `platform.impersonate`) can start a session against an active grant; the `x-impersonation-token` makes the request act as the target user with the platform user recorded as `impersonator_user_id` on every audit row; sessions never outlive the grant and can be revoked/ended. `impersonation.integration.test.ts` (no consent → 403; non-platform → 403; both identities on an impersonated action; auto-expiry; end) |

## Validation, encoding, injection
| Item | Owner | Status | Evidence |
|---|---|---|---|
| Zod validation on all inputs (body, query, params, headers used) | T05 | done | `fastify-type-provider-zod` validator compiler; every route declares `body`/`query`/`params`; `app.integration.test.ts` (422 on bad body) |
| Response schema validation (no data leaks) | T05 | done | serializer compiler; `response-validation.test.ts` (extra field stripped) + `app.integration.test.ts` (no tenant_id/row_version leak) |
| Parameterised SQL only (Drizzle / `sql` template); Semgrep rule bans raw string SQL | T03/T05 | partial | `.semgrep/comdigit.yml` rule `no-raw-string-sql` + fixtures; CI `semgrep` job (T03). API uses postgres.js tagged templates only (no string SQL) in T05 |
| File uploads: type sniffing, size limits, image re-encode, no SVG execution | T13 | todo | |
| Import files (CSV/XLSX): formula-injection safe on export | T16/T35 | done (T16) | `@comdigit/core` `escapeFormulaInjection` prefixes a cell beginning `= + - @` (or tab/CR) with `'`; applied to every CSV export cell by `stringifyCsv({sanitize:true})`. XLSX exports write inline strings (never evaluated as formulas). `csv.test.ts` (escaping + predicate) + `import-export.integration.test.ts` (export asserts `'=SUM(A1)` and no bare leading `=`). Imports are validated row-by-row (Zod-typed coercion in `@comdigit/core`) with a dry run before any write |

## Web and API hardening
| Item | Owner | Status | Evidence |
|---|---|---|---|
| Strict CSP (nonce-based) for admin, fleet, PWA; Tauri CSP | T11/T21 | todo | |
| CORS allowlist per instance | T05 | done | `@fastify/cors` exact-origin allowlist (`CORS_ORIGINS`; empty = same-origin only) in `apps/api/src/plugins/security.ts` |
| Security headers (HSTS, XCTO, Referrer-Policy, Permissions-Policy, frame-ancestors) | T05/T11b | done | `@fastify/helmet` (CSP `default-src 'none'`, HSTS, no-referrer, frame-ancestors none) on the API. Admin shell: per-request **nonce CSP** in `apps/admin/src/proxy.ts` (`buildCsp`, `apps/admin/src/lib/csp.ts`) — `script-src 'self' 'nonce-…' 'strict-dynamic'`, no `'unsafe-inline'`; XCTO/Referrer-Policy/X-Frame-Options/Permissions-Policy in `next.config.mjs`. `csp.test.ts` (no inline/eval in `script-src`) + Playwright asserts the live header |
| Rate-limit classes (auth, write, read, sync, public) | T05 | done | `apps/api/src/registry/rate-classes.ts` + `plugins/rate-limit.ts`; each route declares a `rateClass`; 429 is problem+json with `retry-after` (`plugins/rate-limit.test.ts`) |
| RFC 9457 errors with no stack traces in production | T05 | done | `apps/api/src/errors.ts` (problem+json; generic detail in prod); `errors.test.ts` + `app.integration.test.ts` (404/401/403/409) |
| Cloudflare WAF managed rules; TLS Full (strict); origin locked to Cloudflare IPs | T06 | partial | Blueprint: `infra/cloud-init/cell.yaml` (ufw deny-inbound except 22/443), `infra/compose/Caddyfile.template` (`trusted_proxies cloudflare`, Origin CA), `infra/README.md` origin-lock steps. Live enforcement needs the Cloudflare account/WAF (T06 prereq) |

## Data protection and privacy
| Item | Owner | Status | Evidence |
|---|---|---|---|
| pino redaction paths for secrets and personal data | T05 | done | `apps/api/src/logger.ts` `REDACT_PATHS` (authorization, cookies, password, pin, token, phone, email, apiKey, pass, smtpPass, resendApiKey, brevoApiKey); `logger.test.ts` (incl. email-credential leak test) |
| Sentry PII scrubbing (server + client + Tauri) | T41 | todo | |
| Backups encrypted (WAL-G libsodium, dumps) | T06 | partial | `infra/walg` (WAL-G `WALG_LIBSODIUM_KEY`, encrypted `pg_dump` in `dump-all.sh`), `compose.cell.yml` continuous archive + nightly dumps. Live run to R2 needs the R2 account (T06 prereq) |
| PDPA tools: export, rectify, delete-or-anonymise, consent flags, retention | T31/T43 | todo | |
| Diagnostics bundle redacts personal data; uploaded with consent | T40 | todo | |
| Phone POS: OS lock required where detectable; remote wipe | T28 | todo | |

## Logging and audit
| Item | Owner | Status | Evidence |
|---|---|---|---|
| Append-only audit log (UPDATE/DELETE revoked) for sensitive actions | T09 | done | `audit_log` is a `tenantTable(..., { appendOnly: true })` → app role gets SELECT+INSERT only (`migrations/0006_access_audit.sql`, `schema/audit.ts`). Per-tenant SHA-256 hash chain (`apps/api/src/modules/audit/service.ts` `record`/`verifyChain`). `audit.integration.test.ts` (app role UPDATE/DELETE rejected; clean chain verifies; out-of-band edit detected) |
| Audit coverage: overrides, voids, reversals, refunds, discount over limit, no-sale, price override, permission/licence changes, impersonation, data export | T09+ | partial | T09: override grant/use. T12: user invite/accept/resend/cancel, role assignment changes, deactivate/reactivate, 2FA reset, PIN set, role create/update/delete, and impersonation consent/session lifecycle — all via `audit.record()`, which now also carries `impersonator_user_id` from the request context. T16: **data import commit** and **data export** write audit entries (`data.import` / `data.export`, both `sensitive`) via `audit.record()`. The `record()` helper + `sensitive` flags remain the hooks later tasks call for voids/refunds/discounts/etc. |
| Security events alert (lockouts, override spikes, revoked device contact) | T41 | todo | |

## Secrets and configuration
| Item | Owner | Status | Evidence |
|---|---|---|---|
| No secrets in repo; gitleaks pre-commit + CI | T02/T03 | done | pre-commit hook in `lefthook.yml`; CI `gitleaks` job scans full history (`.github/workflows/ci.yml`) |
| Per-customer secrets generated at provisioning; stored root-only on the server | T06 | done | `apps/agent/src/secrets.ts` (`generateCustomerSecrets` CSPRNG) + `commands.ts` writes `.env` mode 0600; `secrets.test.ts` (independence, URL-safe, no migrator leak) |
| Licence and release signing keys offline; never in CI | T06/T10 | partial | Release: staging signed with a dedicated `STAGING_RELEASE_SIGNING_KEY` secret (lower trust); beta/stable/security-only signed offline (release.yml, T03). Agent embeds only the public key (`AGENT_RELEASE_PUBLIC_KEY`); `bundle.yml` signing step guarded. Licence keys = T10 |
| Containers run as non-root, read-only rootfs where possible | T05/T06 | partial | `apps/api/Dockerfile` + `apps/agent/Dockerfile` run as `node` (non-root); `infra/compose/customer.compose.template.yml` api `read_only: true` + tmpfs, `cap_drop: ALL`, `no-new-privileges`. Trivy image scan wired in `.github/workflows/bundle.yml` (fail on HIGH/CRITICAL with a fix available; `--ignore-unfixed`). Images carry production dependencies only and no npm |

## Supply chain
| Item | Owner | Status | Evidence |
|---|---|---|---|
| pnpm `minimumReleaseAge` (7 days), install-script allowlist (`allowBuilds`, pnpm 11's renamed `onlyBuiltDependencies`), `strictPeerDependencies`, committed lockfile | T02 | done | `pnpm-workspace.yaml`; `--frozen-lockfile` enforced in CI (T03) |
| Module boundaries enforced by dependency-cruiser (`pnpm run boundaries`) | T02 | done | `.dependency-cruiser.cjs`; fixture + planted-violation tests |
| osv-scanner, Semgrep CE, Trivy in CI; fail on high/critical | T03 | done | CI jobs `osv-scanner`, `semgrep`, `trivy` (fail on HIGH/CRITICAL). Trivy = fs/secret/misconfig in CI; image scan in `bundle.yml` ignores CVEs with no released fix; dated, path-limited exceptions in `infra/trivy-image-ignore.yaml` |
| Renovate grouping; majors reviewed manually | T03 | done | `renovate.json`: grouped non-major, majors need dashboard approval, 7-day minimumReleaseAge, security alerts bypass age |
| Signed release bundles verified by the agent | T06 | done | `apps/agent/src/signing.ts` (Ed25519 verify, `verifyOrThrow`) + `release-store.ts` (`fetchVerifiedManifest` verifies before parse) + `manifest.ts` (expand-only enforced); `signing.test.ts`, `release-store.test.ts` (tampered manifest/wrong key/bad length refused) |
| Signed Windows installer and Android AAB | T21/T28/T46 | todo | |

## Assurance
| Item | Owner | Status | Evidence |
|---|---|---|---|
| claude-security scan at each milestone end; findings triaged | each milestone | todo | |
| Incident response plan + tabletop | T43 | todo | |
| External review of findings before v1.0 (optional, if budget) | T43 | todo | |
