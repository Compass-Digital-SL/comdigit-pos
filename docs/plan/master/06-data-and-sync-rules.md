<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 6. Data and sync rules (full spec: `docs/architecture/sync-protocol.md`, T20)

**Core data rules:**
- Money is an integer in minor units (`bigint`); quantities are `numeric(14,3)`; no floats for money.
- IDs are UUIDv7. Timestamps are `timestamptz` UTC, shown in Asia/Colombo.
- **Append-only ledgers** for stock (per batch and serial), cash, customer credit and loyalty points.
- **One `sales` model with a `channel` field.** A reversal is a linked transaction; nothing is ever deleted.

**Protocol:**
- Pull uses `row_version` cursors scoped to the terminal; the first sync is a snapshot.
- Push sends idempotent commands, each with a UUID and a per-terminal sequence number. The server supports protocol versions N and N-1.
- Terminals keep 30 days of synced sales for DR re-push.

**Conflict resolution:**

| Situation | Rule |
|---|---|
| Same stock sold on several offline terminals | Terminals send **movements**, never levels. Oversell policy per tenant: *allow and flag* (default) or *warn*. Negative-stock report. |
| Duplicates (retry, double-click, re-push after restore) | Command UUID, `sale_id` and `(terminal, receipt_seq)` are unique; a retry returns the original result. Look-alike sales (same terminal and total, under 60 s apart) are flagged, not blocked. |
| Gaps or out-of-order commands | Processed in `terminal_seq` order; a gap holds later commands for N minutes, then they process and the gap is recorded. |
| Same serial/IMEI sold twice offline | Both sales stand; a serial conflict is queued for a manager to resolve. |
| Batch picked offline is exhausted or expired on the server | The sale stands; the server re-allocates to another batch (FEFO) and flags it. **Pharmacy: the terminal blocks known-expired batches offline.** |
| Customer created twice offline (same phone) | Phone is unique per tenant → automatic merge, sales re-pointed, logged. |
| Credit sale offline | Allowed up to last-synced available credit minus this terminal's unsynced credit; above that, a manager override. Over-limit after sync is flagged. |
| Loyalty offline | **Earning** is always allowed (ledger). **Redeeming** needs an online balance check; offline it's limited to a configurable allowance (default 0 or small), with over-redemption flagged. |
| Price changed while offline | The sale keeps the terminal's snapshot, plus an "outdated price" report. Pharmacy: **MRP cap enforced on the terminal** from the last-synced MRP. |
| Reverse sale offline | Allowed for this terminal's own sales; another terminal's sale needs online lookup or a manager override. |
| Clock skew | Business date comes from the shift; skew over 5 min is flagged. |
| Rejected command | **Quarantine**: never deleted; reviewed in the back office with fix-and-replay or void-with-reason. |

---

