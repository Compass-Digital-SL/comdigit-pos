<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 10. Backups and DR

- **Self-hosted Postgres (cells and self-owned):**
  - WAL-G continuous WAL archive to R2 (`archive_timeout` 60 s) with nightly base backups.
  - **Plus a nightly per-customer `pg_dump`** for single-customer restores and portability.
  - Encrypted.
  - **Retention:** 7-day PITR window, 30 daily and 12 monthly backups.
  - Weekly automated restore test by the agent; a quarterly manual drill.
- **Targets:**
  - **RPO ≤ 5 min** for back-office data.
  - **POS sales RPO ≈ 0**: terminals re-push 30 days of sales after a restore, idempotently.
  - **RTO ≤ 4 h** for a whole cell or self-owned server; **≤ 1 h** for a single customer restored from their dump.
- **Managed-DB option (Supabase/DO):** provider daily backups plus nightly dumps to R2. Back-office RPO is 24 h; POS sales still ≈ 0.
- **Terminals:** local DB, journal, and a pre-update local backup.
- **Compass ops:** R2 versioning plus nightly dumps of the fleet console.

---

