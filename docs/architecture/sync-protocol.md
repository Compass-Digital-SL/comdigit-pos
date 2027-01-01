# Sync protocol and conflict rules (normative)

Status: **normative**. The rules here are law for T20–T25, T28 and every later task touching POS data (ADR-0007). Changing a rule requires an ADR amendment.

## 1. Principles
1. **Local first:** a terminal never waits for the network to sell. Its SQLite is authoritative **for its own unsynced commands only**. The server is authoritative for everything else.
2. **Commands, not state:** terminals push **commands** (`sale.complete`, `shift.open`, …) carrying facts (movements, tenders), never stock levels or balances.
3. **Idempotent:** every command has a `command_id` (UUIDv7) and a per-terminal `terminal_seq`. Replaying a command returns the original result.
4. **Server recomputes:** the server recomputes totals with `packages/core` and flags any mismatch. It never silently rewrites what the customer paid.
5. **Nothing is lost silently:** a command the server can't apply goes to **quarantine**, never to the bin.

## 2. Enrolment and auth
1. A manager creates a terminal in the back office (or from the phone POS with manager login) → a **pairing code** (8 chars, 10 min TTL) or QR.
2. The terminal posts the code with its device public key → receives a **device credential**: refresh token (rotating, 90 days) + short-lived access token (15 min), bound to the terminal id.
3. Cashier login on the terminal uses a **PIN**, verified offline against a per-device salted hash (argon2id), with lockout after N tries. Staff/PIN data arrives through pull.
4. **Revoke:** marks the terminal revoked. At its next contact the terminal gets `410 revoked` + a `wipe` instruction. It deletes the local DB and journal **after** pushing any unsynced commands, if the server accepts them.

> Implementation note (T20, not a rule change): the "signed JWT" access token in R1 is an HMAC-signed compact token (`base64url(claims).base64url(HMAC-SHA256)`) keyed on the server auth secret — functionally an HS256 JWS. It is stateless (never stored); the refresh token and pairing code are stored only as SHA-256 hashes.

## 3. Endpoints (`/sync/v{N}`)
| Endpoint | Purpose |
|---|---|
| `POST /enrol` | Pairing code + device key → credentials, terminal config |
| `POST /token` | Rotate access token |
| `GET /snapshot?scope=…` | Initial full load (paged, gzip). Includes `as_of` cursor. |
| `GET /pull?cursor=…&limit=…` | Deltas since cursor (rows ordered by `row_version`), including tombstones for archived rows |
| `POST /push` | Batch of commands (≤ 200 or ≤ 1 MB), in `terminal_seq` order |
| `POST /health` | Terminal health report (version, unsynced count/age, last self-check, clock offset, storage) |
| `GET /config` | Device profile, settings, keymap, feature registry |

**Versioning:** the server serves protocol **N and N-1**. A terminal on N-2 gets `426 Upgrade Required` and keeps selling offline while it updates.

## 4. Pull
- **Cursor:** the max `row_version` the terminal has applied **per scope**. Scopes: catalog, prices, stock (location), customers, staff, settings, promotions(R2).
- The **terminal scope filter** limits data to the terminal's location(s) and the modules enabled.
- **Snapshot:** first sync, or after a cursor falls behind the server's retention of tombstones (90 days).
- **Rows apply in one SQLite transaction per page.** The cursor advances only after commit.

## 5. Push and command processing
```
POST /push { terminal_id, protocol, commands: [ { command_id, terminal_seq, type, occurred_at, payload } ] }
→ 200 { results: [ { command_id, status: applied|duplicate|quarantined|held, server_ref?, flags[] } ], next_expected_seq }
```
- The server processes commands **in `terminal_seq` order** per terminal.
- **Duplicate** (`command_id` already stored): returns the stored result. **Unique constraints** also cover `sale_id` and `(terminal_id, receipt_no)`.
- **Gap** (`terminal_seq` > expected): later commands are `held` for **10 minutes** (configurable) waiting for the missing seq. Then they apply and a `sequence_gap` incident is recorded for the manager.
- **Command types (R1):** `sale.complete`, `sale.void_after_payment` (abandon with card void), `sale.reverse`, `return.complete`, `shift.open`, `shift.cash_movement`, `shift.close`, `customer.upsert`, `customer.payment`, `credit.sale`, `loyalty.adjust_request`, `card.tender_uncertain_resolve`, `stock.count_submit`, `rx.record`, `override.used`.

## 6. Conflict rules
| # | Situation | Rule |
|---|---|---|
| C1 | Same stock sold offline on several terminals | Terminals send **movements**. Oversell policy per tenant: **allow & flag** (default) or **warn** at the terminal using last-synced stock. Negative stock shows in the negative-stock report. |
| C2 | Duplicate command (retry, double-click, re-push after restore) | Dedup by `command_id`, `sale_id`, `(terminal_id, receipt_no)`. The retry returns the original result. |
| C3 | Look-alike sale (same terminal, same total, < 60 s apart, different ids) | Both stand; flagged `possible_duplicate` for review. Never auto-merged. |
| C4 | Gap / out-of-order | Ordered by `terminal_seq`; held 10 min, then applied with a `sequence_gap` incident. |
| C5 | Same serial/IMEI sold twice offline | Both sales stand; a **serial conflict** is queued for manager resolution (swap serial, reverse one). |
| C6 | Batch exhausted or expired on the server | The sale stands; the server **re-allocates FEFO** and flags it. **Pharmacy:** terminals block **known-expired** batches offline (by expiry date, no network needed). |
| C7 | Same customer created twice offline (same phone) | Phone unique per tenant → **automatic merge** into the earliest record; sales/ledgers re-pointed; logged. |
| C8 | Credit sale offline | Allowed if `amount ≤ last_synced_available_credit − this terminal's unsynced credit`. Above that: manager override. Over limit after sync → flagged. |
| C9 | Loyalty offline | **Earn** always (ledger). **Redeem** needs an online balance check; offline it's capped at `loyalty.offline_redeem_allowance` (default 0). Over-redemption after sync → flagged; the balance may go negative and is shown. |
| C10 | Price changed while offline | The sale keeps the **terminal's price snapshot**; listed in the *outdated price sales* report. **Pharmacy:** the MRP cap from the last-synced MRP is enforced on the terminal. |
| C11 | Reverse sale offline | Allowed for this terminal's own sales (local data). Another terminal's sale needs an online lookup or a manager override with manual entry of the reference. |
| C12 | Clock skew | Business date from the open shift. Server compares `occurred_at` to receive time and the health-reported offset; skew > 5 min → flagged. |
| C13 | Server rejects a command (validation, unknown product, module off) | **Quarantine** with reason. Back-office review: fix-and-replay or void-with-reason (audited). Never deleted. |
| C14 | Master-data edit conflicts (back office only) | Optimistic concurrency via `row_version` → 409; the user reloads. Terminals never edit master data in R1 except `customer.upsert` (C7). |
| C15 | Card approved, POS crashed | The local DB has the tender before finalise; the recovery screen forces complete or void-with-reference (ADR-0011). |

## 7. Terminal durability (ADR-0006)
- SQLite WAL with `synchronous=FULL`. Sale lines, tenders, the outbox command and the journal line are written in one transaction, then fsync'd. The journal append is an fsync'd JSONL line.
- **Startup self-check:**
  1. `PRAGMA quick_check`.
  2. Journal ↔ DB cross-check; re-import sales found only in the journal.
  3. Receipt gap scan.
  4. "Committed but not printed" reprint prompt.
  5. Report to `/health`.
- **Safe mode:** if the self-check fails, selling continues into a fresh DB + journal. Support recovers the old DB (T40).
- **Retention:** 30 days of synced sales kept for **re-push after a server restore**. On a restore event, the server raises `resync_epoch` and terminals re-push everything newer than the restore point (dedup makes this safe).

## 8. Required test matrix (T20 delivers, T44 extends)
| Test | Expectation |
|---|---|
| Push same batch twice | Second returns `duplicate`, no double movements |
| Push with seq gap then fill | Held, then applied in order; gap healed with no incident if filled within the window |
| Two terminals sell last unit offline | Both applied; negative stock flagged |
| Same IMEI on two terminals | Both applied; serial conflict queued |
| Expired batch (pharmacy) offline | Blocked on the terminal |
| Duplicate customer phone | Merged, ledgers re-pointed |
| Credit over limit offline | Blocked without override; override audited |
| Loyalty redeem offline > allowance | Blocked |
| Price change mid-offline | Sale keeps snapshot; appears in report |
| N-1 client | Accepted; N-2 gets 426 |
| Server restored to T-1h | Terminals re-push; final totals equal pre-incident |
| Kill power mid-sale (simulated) | On restart: sale either fully present or absent; journal cross-check consistent |
| Revoked terminal | Pushes accepted, then wipe |
| Command rejected | Quarantined; replay after fix applies once |

### Implementation status — `sale.complete` ingestion (T23)

The `sale.complete` and `card.tender_uncertain_resolve` handlers (`apps/api/src/modules/sales/ingest.ts`) now land the sale-side conflict rules, recomputing totals with `@comdigit/core` and flagging — never rewriting — any disagreement (§1.4):

- **C2** — idempotent: a crash-resend (same `command_id`) returns `duplicate` at the sync layer; a defensive `ON CONFLICT (tenant_id, id)` on `sales` makes the handler itself a no-op on replay.
- **C3** — a look-alike sale (same terminal, same total, < 60 s apart, different id) is flagged `possible_duplicate`; both stand.
- **C5** — a serial already sold queues a serial conflict (`serial_conflict`).
- **C6** — batch draws are posted as sent; server re-allocation of exhausted batches is a follow-up (below).
- **C8** — a credit (`account`) tender above the customer's last-synced available credit is flagged `credit_over_limit`; the debit still posts to the append-only `customer_credit_ledger`.
- **C9** — loyalty earn/redeem post to the append-only `loyalty_ledger`; the earn/redeem rules are recomputed by T32.
- **C15** — the POS pay screen holds an approved card tender before finalise and blocks abandoning the sale; the terminal-side recovery screen is covered by T23's pay flow (ADR-0011).

Covered by `apps/api/src/modules/sales/sales.integration.test.ts` (idempotency, total mismatch, C3, C8, receipt-gap, read API) against a real Postgres.

### Implementation status — `shift.*` (T25)

Handlers are in `apps/api/src/modules/shifts/handlers.ts`.

- **`shift.open`** — quarantined while another shift is open on the terminal.
- **`shift.cash_movement`** — a missing permission is flagged `unauthorised`, not refused: the drawer was already opened. A movement after close is stored and flagged `shift_closed`; the Z does not change.
- **`shift.close`** — the server recomputes the Z from its own ledger. It flags `z_mismatch` when the terminal declared something else, and also `cash_variance`, `card_not_reconciled`, `card_unmatched`, `settlement_total_mismatch` and `unauthorised` (neither the closer nor the approver holds `shift.open`). It emits `shift.closed`, plus `shift.cash_variance` when over the limit (delivery: T36).
- **C12** — the business date of a sale or return comes from its shift.
- **N-1** — a sale without `shiftId` is linked to the terminal's open shift, if any.
