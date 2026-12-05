# Backup and restore (support manual)

Plain-language guide for support staff. The full operator steps are in
`docs/runbooks/`; this page is what to tell a customer and when to escalate.

## What's protected

- **Every customer has their own database**, backed up independently.
- The back-office database is backed up **continuously** (a near-live copy) plus
  a **nightly** snapshot, all encrypted and stored off-site.
- **Sales never rely only on the server.** Each till keeps the last 30 days of
  sales and re-sends anything the server missed after a restore — automatically,
  with no duplicates. Selling keeps working even with no internet.

## Targets (what we promise)

| Situation | Data loss (RPO) | Time to recover (RTO) |
|---|---|---|
| Back-office data (self-hosted) | ≤ 5 minutes | ≤ 1 hour for one shop; ≤ 4 hours for a whole server |
| Sales on the tills | ≈ none (tills re-send) | selling never stops |

## Common requests

- **"We imported the wrong file / deleted the wrong things."** We can roll that
  shop's data back to just before it happened (point-in-time restore). Get the
  **date and time** it went wrong. Escalate with the shop name and that time →
  operator runs `restore-customer-pitr.md`.
- **"Our data looks gone / corrupted."** Escalate with the shop name → operator
  restores the latest snapshot (`restore-customer-dump.md`); tills then re-send
  recent sales.
- **"Is our data safe / can we get a copy?"** Yes — each customer can always get
  a full export of their own database. Raise an export request.

## After a restore

The system reconciles automatically: tills re-send recent sales and support runs
a **reconciliation report** (sales counts and totals per till per day) to confirm
the numbers match what the shop recorded. Always confirm this with the customer
before closing the ticket.

## When to escalate immediately

- Any request involving **restoring**, **point-in-time recovery**, or a **whole
  server/cell being down** → escalate to on-call ops; do not attempt restores
  from the support console.
- A till that still can't sell **offline** → that is a terminal issue (T21/T40
  safe-mode), not a backup issue.
