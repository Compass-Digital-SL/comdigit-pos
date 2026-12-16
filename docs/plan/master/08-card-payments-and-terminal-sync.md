<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 8. Card payments: how the POS and the bank card machine stay in step

**R1 uses "standalone" card machines**: the cashier types the amount into the bank's machine, and the two machines don't talk to each other. The POS guards against the three ways they can disagree:

1. **Approved on the bank machine, but the POS sale crashed or was cancelled.** The customer is charged and no sale exists.
   - After a crash, the POS reopens the unfinished sale on restart.
   - If a cashier cancels a sale that already has a card approval recorded, the POS forces a choice: complete the sale, or **void on the bank machine** and enter the void slip reference.
2. **Declined on the bank machine, but the cashier marks "card paid".** A sale is recorded with no money behind it.
   - Card payment requires the **approval code and last 4 digits** from the bank slip.
   - Without them, only a **manager override** (supervisor PIN, reason, audited) can complete it.
3. **Unclear result** (timeout, no slip).
   - The cashier must check the machine's last transaction before **retrying**, so the customer isn't charged twice.
   - If still unclear, the payment is marked **"uncertain"** for review.
4. **End of day:** POS card totals are matched transaction by transaction (approval codes) against the bank machine's settlement report, and differences are listed.

**True sync (ECR integration):** the POS sends the amount to the bank machine and receives the result automatically.
- R1 ships a **`PaymentTerminal` adapter interface** for this.
- The first bank integration comes in **R2**, once a pilot customer's acquiring bank provides its ECR protocol and certification. Android smart terminals (PAX/Sunmi, app-to-app) are an alternative route.
- **Online payments (R5) spec, locked now:**
  - States: `created → pending → paid|failed|expired|cancelled → refunded`, plus `uncertain`.
  - Gateway webhooks are verified and handled idempotently by gateway transaction ID; uncertain payments are polled, then go to manual review.
  - Double payments are flagged for refund; daily settlement reconciliation.

---

