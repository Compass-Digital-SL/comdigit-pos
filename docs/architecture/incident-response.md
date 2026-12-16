# Security incident response plan

Owner: Compass Digital. T43 finalises this doc and runs a tabletop exercise before v1.0. For Compass-hosted customers Compass acts as **processor**; the customer is the **controller** under the PDPA (ADR-0018).

## Severity
| Sev | Definition | Response start | Customer notice |
|---|---|---|---|
| SEV1 | Confirmed data exposure, active compromise, ransomware, signing-key leak | ≤ 30 min, 24/7 | Same day (controller notified without undue delay; supports PDPA breach notification) |
| SEV2 | Suspected compromise, leaked secret not yet used, a single compromised account | ≤ 2 h | ≤ 24 h if customer data could be affected |
| SEV3 | Vulnerability with no evidence of exploitation | Next business day | In the release notes |

## Roles
- **Incident lead:** coordinates and decides; keeps the timeline.
- **Ops engineer:** containment, forensics, restore.
- **Comms:** customer and authority communication (with the customer as controller).
- **Scribe:** timeline and evidence log.

A contact tree (names, phones, backups) is kept in the private ops vault, not in this repo.

## Standard steps
1. **Detect and triage:** alert, report or customer call → open an incident record → assign a severity.
2. **Contain:** the runbook below.
3. **Preserve evidence:** snapshot volumes, export the audit log and access logs, and keep copies (read-only) before changing anything else.
4. **Eradicate and recover.**
5. **Notify:** the customer (controller) with facts, scope, actions and next steps. Help them with PDPA notifications.
6. **Post-mortem within 5 business days:** blameless, with actions tracked as GitHub issues.

**Break-glass access:**
- Two sealed admin credentials per cell, stored offline. Using one requires two people.
- Every use is logged in the incident record, and the credential is rotated after use.

## Runbooks
### R1: Compromised staff account
1. Revoke all sessions and device tokens for the user, and disable the account.
2. Reset the password and TOTP; the user re-enrols 2FA.
3. Review the audit log from the first suspicious login: overrides, refunds, price changes, exports, permission changes.
4. Reverse fraudulent transactions as linked reversals, never by deletion.
5. Notify the customer owner and document the incident.

### R2: Leaked API key, secret or credential
1. Identify the secret type and scope (DB password, session secret, SMS/email gateway key, R2 key, licence or release signing key).
2. **Rotate immediately.** The agent supports per-customer secret rotation (`agent rotate-secret`).
3. Search the logs for use of the leaked secret.
4. **If a signing key leaked (SEV1):**
   1. Freeze all channels.
   2. Issue a new key.
   3. Ship a signed key-rotation manifest (agents pin both keys during transition).
   4. Revoke the old key.
5. Purge the secret from Git history if relevant (BFG), and force a gitleaks rule update.

### R3: Lost or stolen phone or PC (POS terminal)
1. Revoke the terminal in the back office; it is wiped at next contact (sync-protocol §2).
2. Check its unsynced-age at the last heartbeat; recover sales from other evidence (paper slips, card settlement) if they were never synced.
3. Reset the PINs of staff who used that device.

### R4: Ransomware on a POS PC
1. Isolate the PC from the network and revoke the terminal.
2. Bill on a phone POS or another terminal meanwhile.
3. Reinstall Windows (do not trust it), reinstall the POS and re-enrol it.
4. Recover unsynced sales from the journal or DB **only from an offline copy scanned clean**; support imports them through the recovery tool (T40).

### R5: Ransomware or compromise of a cell or server
1. Isolate: Cloudflare blocks the hostnames, the firewall drops traffic, and the snapshot is preserved.
2. Rebuild a fresh server from the blueprint (cloud-init + compose).
3. **PITR-restore each customer DB** to before the first indicator of compromise (WAL-G).
4. Rotate **all** secrets (DB, sessions, gateways, agent enrolment); invalidate every session and device token.
5. Terminals re-push 30 days of sales; reconcile the totals.
6. Notify all affected customers.

### R6: Suspected exposure of one customer's data
1. Contain: revoke the suspected access path, block the IP or account, and patch.
2. Scope the exposure from audit, access and Cloudflare logs: which records, which subjects, which time window.
3. Notify the customer (controller) with the scope and help their PDPA notification.
4. If isolation failed (cross-customer), treat it as SEV1 for **all customers on the cell** and run the isolation test suite against production config.

### R7: Supply-chain compromise (malicious dependency or build)
1. Freeze channels and stop CI releases.
2. Identify affected versions (SBOM, lockfile diff).
3. Yank the affected releases from the manifest; agents roll back to the last good version.
4. Rebuild clean from a verified lockfile; rotate any secrets present in the build environment.
5. Issue a security-only release and notify customers.
