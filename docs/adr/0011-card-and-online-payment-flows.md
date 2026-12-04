# ADR-0011: Card terminal flows, PaymentTerminal adapter, online payment state machine
- **Status:** Accepted
- **Date:** 2026-12-04

## Context
In Release 1, shops use **standalone bank card machines**. The cashier types the amount into the bank's machine, and the POS doesn't talk to it. The two machines can disagree. True integration (ECR) needs each bank's protocol and certification, which is outside Compass's control. Online payments arrive in R5 and need the same rigour.

## Decision: card-present payments (R1)
1. **Card tender requires evidence:** the approval/auth code and the last 4 card digits from the bank slip. Without them, only a **manager override** (supervisor PIN plus reason, audited) can complete the tender.
2. **Approved, then the sale is abandoned or crashes:** the card tender is written to the local DB **before** the sale is finalised. On restart, a **recovery screen** shows the incomplete sale with its payment, and the cashier must complete it. If a cashier cancels a sale that has a recorded approval, the POS forces either *complete* or *void on the bank machine and enter the void reference*.
3. **Uncertain result** (timeout, no slip): the cashier must check the machine's last-transaction report before **retrying**, to avoid a double charge. If still unclear, the tender is recorded as `uncertain` and flagged for end-of-day review.
4. **End of day:** card totals are matched transaction by transaction (approval code, amount, last 4 digits) against the bank machine's settlement report. The report is entered or imported at shift close (T25). Variances are listed and audited.
- **`PaymentTerminal` adapter interface** in R1: `startPayment`, `cancel`, `queryLast`, `void`, `refund`, `settlementReport`, with outcomes `approved | declined | cancelled | uncertain`. Standalone mode implements it manually. **R2** adds the first bank ECR adapter, or Android smart-terminal app-to-app (PAX/Sunmi), once a pilot bank provides specs.

## Decision: online payments (R5, specified now)
- **States:** `created → pending → paid | failed | expired | cancelled`, then `refunded | partially_refunded`; plus `uncertain`.
- **Webhooks:**
  - Gateway notifications (e.g. PayHere `notify_url`) are **signature-verified** and processed **idempotently by gateway transaction id**.
  - The browser return URL is never trusted on its own.
- **Uncertain or pending payments** are polled through the gateway retrieval API with backoff. After N hours they go to a manual review queue.
- **Double payment** for one order is detected automatically and flagged for refund. Stock reservations expire with the payment.
- **Daily settlement reconciliation** against the gateway's settlement report, with discrepancies listed.

## Consequences
- No card data ever touches our systems (out of PCI DSS scope). Only approval codes and last-4 digits are stored.
- Cashiers have a few extra keystrokes per card sale until ECR integration lands. This is the safety cost of standalone terminals.

## Alternatives considered
- **Trusting the cashier's "card paid" click:** this is the main source of unreconciled sales. Rejected.
