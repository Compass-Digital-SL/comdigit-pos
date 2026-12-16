<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 9. Security, PDPA and incident response

**Baseline:** OWASP ASVS L2 checklist (`docs/architecture/security.md`), updated by every task.

**Enforced in code:**
- **Isolation:** a separate database and role per customer, plus FORCE RLS. Generated cross-tenant and cross-database tests run in CI.
- **Authorisation and validation:** every route declares its permission and module (CI-checked); Zod validates requests **and responses**.
- **Authentication:** argon2id; TOTP required for Owner/Admin/Platform. Cookies are httpOnly, Secure and SameSite. Device tokens rotate and can be revoked (phones too). PIN hashes are salted per device, with lockout.
- **Edge and records:** rate limits, CSP, CORS allowlist, CSRF protection, Cloudflare WAF. Append-only audit log.
- **Phone POS:** OS-level device lock required (checked where possible); remote revoke wipes the phone's local data at its next contact.

**Release integrity:** signed release bundles, signed desktop installer, signed Android APK/AAB.

**Supply chain:** pnpm `minimumReleaseAge`, `onlyBuiltDependencies`, lockfile-only installs; gitleaks, osv-scanner, Semgrep CE and Trivy (CodeQL isn't available on Free); Renovate.

**PDPA** (core parts in force **1 Jan 2027**):
- The customer is the controller; Compass is a **processor** for Compass-hosted customers.
- **T43 compliance pack:** processor agreement, privacy notice, DPIA, DPO guidance, breach procedure, records of processing.
- In the product: data subject tools (export, rectify, delete or anonymise), consent flags, retention settings.
- **Hosting location:** a Sri Lankan host, or Singapore/India with **legal review** (an R1 go-live gate).

**Incident response** (T43, practised as a tabletop exercise):
- Severity levels, roles, contact tree, evidence preservation and break-glass access.
- **Runbooks:**
  - **Compromised account:** revoke sessions and device tokens, reset credentials, review the audit log, notify the customer.
  - **Leaked API key or secret:** rotate and revoke, search logs for use, notify.
  - **Lost or stolen phone or PC:** revoke the device and remote-wipe its local data at next contact; recover unsynced sales where possible.
  - **Ransomware on a POS PC:** isolate, revoke, reinstall, re-enrol, recover from the journal.
  - **Ransomware on a cell or server:** rebuild from the blueprint, PITR-restore every affected database to before the infection, rotate all secrets.
  - **Suspected exposure of one customer's data:** contain, scope it from audit and access logs, notify the customer (controller), support their PDPA notification, post-mortem.
  - **Supply-chain compromise:** channel freeze, yank, re-release.

---

