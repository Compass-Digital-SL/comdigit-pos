<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 13. Support and operations (T40, T45)

- **Onboarding playbook:**
  1. Requirements checklist.
  2. Hosting choice (Compass-hosted or self-owned).
  3. Provision.
  4. Template and configuration.
  5. Data migration.
  6. Hardware install against the Supported Hardware List.
  7. Phone POS install and pairing.
  8. Training.
  9. Go-live.
  10. Two weeks of hypercare.
- **Data migration:** import wizard (products, barcodes, customers with credit and loyalty opening balances, suppliers, serials, batches with expiry, opening stock); dry run; validation report; **stock cut-over procedure**.
- **Troubleshooting guides:** printer, Bluetooth pairing, scanner, camera, drawer, sync stuck, terminal offline, clock skew, update failed.
- **Remote support:** in-app diagnostics bundle (PII-redacted, uploaded with consent); RustDesk (self-hosted) or AnyDesk with consent; break-glass server access.
- **Update recovery:**
  - Desktop POS: pre-update local backup, channels, pin or roll back, **safe mode**.
  - Android: staged Play rollout with halt.
  - Server: automatic agent rollback.
- **Ticketing:** Jira Service Management Free (3 agents), with SLAs per support plan.

---

