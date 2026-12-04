# ADR-0007: Sync protocol and conflict resolution rules
- **Status:** Accepted
- **Date:** 2026-12-04

## Context
Several terminals per shop, including phones during power cuts, sell offline at the same time. The sync design must make duplicates impossible, keep stock correct, and never silently drop money. It also has to support a future LAN **Store Hub** (R2) without a protocol change.

## Decision
- **Custom outbox and delta-pull protocol**, fully specified in `docs/architecture/sync-protocol.md`.
  - **Pull:** server tables carry `row_version` (from a global sequence, set by trigger) plus tombstones. A terminal pulls changes after its cursor, scoped to its tenant and location. The first sync is a compressed snapshot.
  - **Push:** a terminal pushes **commands** (`CreateSale`, `ReverseSale`, `ReturnSale`, `OpenShift`, `CashMove`, `CloseShift`, `UpsertCustomer`, `RecordCardOutcome`, …). Each command has a UUIDv7 `command_id` and a per-terminal `terminal_seq`. The server validates with `packages/core` and replies with a result per command. **Commands are idempotent.**
  - **Versioning:** protocol version in a header; the server supports N and N-1. A forced update still lets pending commands push first.
  - **Nudges:** SSE "changes available" triggers an immediate pull; otherwise terminals poll every 30–60 s.
  - **Retention:** terminals keep 30 days of synced sales so they can re-push after a server restore (ADR-0014).
  - **Store Hub:** the future hub implements this same API.
- **Conflict rules are normative** (summary; details in the spec):
  - **Stock:** terminals send movements, never levels. Oversell policy per tenant: *allow and flag* (default) or *warn*.
  - **Duplicates:** `command_id`, `sale_id` and `(terminal_id, receipt_seq)` are unique. A retry returns the original result. Look-alike sales are flagged, not blocked.
  - **Ordering:** by `terminal_seq` per terminal. Gaps are held for N minutes, then recorded.
  - **Serial/IMEI double sale:** both sales stand, and a manager resolves the conflict.
  - **Exhausted or expired batch:** the server re-allocates FEFO and flags it. Pharmacy terminals block known-expired batches offline.
  - **Same customer created twice:** merged by `(tenant_id, phone)`.
  - **Credit sales offline:** capped by last-synced available credit minus unsynced local credit, or a manager override.
  - **Loyalty:** earning is always allowed offline. Redeeming needs an online check or stays within a small configurable offline allowance.
  - **Prices:** the terminal's snapshot is honoured and reported as an outdated-price sale. Pharmacy MRP caps are enforced on the terminal.
  - **Reversal:** a terminal can reverse its own sales offline. Another terminal's sale needs online lookup or a manager override.
  - **Clock skew:** business date comes from the shift. Skew over 5 min is flagged.
  - **Rejected commands go to quarantine.** They are never deleted and are resolved in the back office (fix-and-replay or void-with-reason).

## Consequences
- The server is the single arbiter, and nothing a terminal sends is lost: every command is accepted, flagged or quarantined.
- A test matrix covers every rule (T20) and a chaos suite exercises them (T44).

## Alternatives considered
- **Last-write-wins row replication:** silently loses stock and money changes. Rejected.
- **CRDTs:** a poor fit for business invariants such as credit limits, serial uniqueness and MRP. Rejected.
