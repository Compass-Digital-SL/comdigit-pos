<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 3. Hosting: every customer has their own database, in one of two places

```
COMPASS-HOSTED "CELL" (Compass server, ~25 customers)       SELF-OWNED (customer's cloud account)
┌──────────────────────────────────────────────┐            ┌───────────────────────────────┐
│ caddy (per-customer hostnames)               │            │ same stack, ONE customer:     │
│ shared admin UI container                    │            │ caddy, admin, api+worker,     │
│ per customer: api+worker container           │            │ postgres (own DB), wal-g,     │
│ postgres 18 cluster: ONE DATABASE + ROLE     │            │ instance-agent                │
│   PER CUSTOMER (no cross-DB access)          │            └───────────────────────────────┘
│ wal-g → R2 · nightly per-DB dumps            │
│ instance-agent (manages all customers here)  │
└──────────────────────────────────────────────┘
COMPASS OPS: release store (R2, signed bundles) · fleet console · demo/training/staging cell
```
- **One blueprint, two sizes.** A self-owned server is simply a cell with one customer, so there's one codebase, one agent and one update path.
- **Isolation in a Compass cell:**
  - Separate database **and** DB role per customer (`CONNECT` revoked from PUBLIC).
  - A separate API process per customer, holding only its own credentials.
  - RLS on `tenant_id` inside each database as a second layer.
  - Hostname routing in Caddy.
- **Capacity and cost:**
  - Compass cell: 8 GB / 4 vCPU VPS (~$48) runs about 25 small customers, **~$2 per customer per month**. A new cell is added when one fills up.
  - Self-owned: a 2 GB VPS (~$12) or 4 GB for multi-location (~$24), plus the R2 free tier.
- **Restoring a single customer:** from their nightly `pg_dump`, or PITR of the cell into a scratch cluster followed by an export of that one database. **Data portability:** a customer can always receive a full export of their own database.
- **Instance agent:**
  - Pulls the **signed** release manifest for each customer's channel (`stable`/`beta`/`security-only`) and verifies it.
  - Inside the customer's maintenance window: backs up that customer → loads images by digest → migrates their DB → swaps their container → health check → **automatic rollback** on failure.
  - Runs a weekly automated restore test.
  - Sends a heartbeat (versions, health, backup status, terminal-health counts; **no business data**).
  - Compass staging updates through the same agent on every merge, so the update path is tested continuously.
- **Licence and fees (fleet console):**
  - An **Ed25519-signed licence file** per customer records licensed modules, limits (locations, terminals including phones, users), the free service period end (purchase + 3 months) and the update channel. Verified offline.
  - **Selling is never blocked** by licence or fee status.
  - Hosting-fee renewals are tracked for Compass-hosted customers.
  - **Proposed policy (management to confirm):** reminders at 30/7/1 days → 30-day grace → the back office goes read-only while the POS keeps selling and syncing → after a further 90 days with notice, the customer receives a full data export and the instance is archived. Security fixes reach every instance; feature updates only reach instances with active support.

---

