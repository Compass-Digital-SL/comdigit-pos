# ADR-0016: Security baseline (ASVS L2) and supply chain
- **Status:** Accepted
- **Date:** 2026-12-04

## Context
The team made security a priority from day one. The system handles money, personal data (PDPA), pharmacy records and remote devices. Recent npm supply-chain worms show that dependencies are an attack path.

## Decision
- **Baseline:** OWASP ASVS 5 **Level 2**, tracked as a checklist in `docs/architecture/security.md`. Every task updates the items it touches.
- **Enforced controls:**
  - RLS + per-customer DB/role (ADR-0003, ADR-0005).
  - Route registry with a mandatory permission, module and rate class per route.
  - Zod validation of requests **and** responses.
  - argon2id passwords; TOTP for privileged roles; httpOnly, Secure, SameSite cookies; CSRF protection on cookie-authenticated routes.
  - Strict CSP on all web apps; strict CORS allowlist; helmet headers; Cloudflare WAF and TLS (Full strict).
  - Append-only **audit log** for sensitive actions.
  - pino logs with redaction; no personal data in logs or telemetry; Sentry PII scrubbing.
  - Device credentials that can be revoked and remote-wiped.
  - Secrets generated on the server at provisioning and never committed.
- **Supply chain:**
  - pnpm `minimumReleaseAge` (e.g. 7 days) and an `onlyBuiltDependencies` allowlist (install scripts are blocked by default); `--frozen-lockfile` in CI.
  - Renovate with grouped updates and manual review for majors.
  - Scanners in CI: gitleaks, osv-scanner, Semgrep CE; Trivy for images.
  - Releases signed (ADR-0004); desktop installer and Android app signed.
- **Assurance:** a claude-security scan at the end of every milestone, a threat model in T43, an incident response plan (`docs/architecture/incident-response.md`) and a tabletop exercise before go-live.

## Consequences
- Some friction from slower dependency adoption and mandatory declarations, which is the intended trade-off.

## Alternatives considered
- **Relying on GitHub Advanced Security:** not available on the Free plan for private repos.
