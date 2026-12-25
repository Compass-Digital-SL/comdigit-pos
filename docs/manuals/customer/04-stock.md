# 4. Stock

> **Status:** the stock ledger, levels, weighted-average cost, adjustments,
> reorder points and the **serial/IMEI and warranty** features (T17) are written
> here. **Batches and expiry** (T18), **transfers and stock-takes** (T19) and
> **goods received** (T33) get their own sections. Screenshots are added in T45.

Your stock is tracked as a **ledger**: every change — an opening balance, a sale,
a return, an adjustment — is a line that is **added, never edited or deleted**. The
quantity you see on hand is always the sum of those lines, so your stock history
can always be explained. If a figure ever looks wrong, the ledger shows exactly how
it got there.

## 4.1 Stock levels

A **level** is how much of one product variant you have at one location. Levels are
kept up to date automatically as you sell, receive and adjust — you never type a
level in directly; you record the *movement* and the level follows.

- The **negative-stock report** lists anything that has gone below zero. This can
  happen when a sale is allowed while stock is still syncing from another till
  (see "Selling below stock" below); it is a flag to investigate, not an error.
- A **nightly check** recomputes every level from the ledger and alerts us if a
  level and its ledger ever disagree, so drift is caught automatically.

## 4.2 Selling below stock (oversell)

Tills keep selling even while offline, so two tills can occasionally sell the last
unit at the same time. COMDIGIT never blocks or silently rewrites a completed sale:
the sale stands and the oversold line is **flagged** on the negative-stock report
for you to reconcile. Your oversell setting (**allow** or **warn**) only changes
whether the cashier sees a warning on the till.

## 4.3 Adjustments

An **adjustment** corrects a level with a reason — damage, loss, a found item, a
correction after a count. Every adjustment needs the *Adjust stock* permission,
records a **reason**, and is written to the **audit log**. Adjustments are ledger
lines like any other, so the original figures are never lost.

## 4.4 Cost and margin

COMDIGIT tracks a **weighted-average cost** per product variant at each location.
When you receive stock at a new cost, the average is recalculated across what you
already held and what you just received. Each sale records the average cost at that
moment, so your margin reports use the real cost of what was sold — not today's
cost. All cost maths uses whole cents; no rounding drift creeps in.

## 4.5 Reorder points

Set a **reorder point** and **reorder quantity** per variant per location. The
**low-stock** list shows everything at or below its reorder point, with the
suggested quantity to order, so you know what to buy before you run out.

## 4.6 Serial numbers and IMEI

Products marked **serial-tracked** (such as phones, appliances or anything under
warranty) carry an individual **serial number** or **IMEI** for each unit. This
needs the **Serials & warranty** module.

- An **IMEI** is checked for validity when you enter it (the standard 15-digit
  check), so a typo is caught at the counter.
- Each unit moves through a **lifecycle**: *in stock → sold → returned*, and
  *in transit*, *RMA* (sent back to the supplier) or *written off* as needed.
- A unit **cannot be sold twice**. If a second till sold the same serial while
  offline, both sales stand and the clash is placed on a **conflict queue** for a
  manager to resolve (swap the serial, or reverse one sale). Resolving a conflict
  is recorded in the audit log.
- Each serial keeps its full **history** — every movement it was part of.

## 4.7 Warranty lookup

Look up any serial or IMEI to see its **warranty**: when it was sold, to which
customer, and the **warranty end date**. The warranty period is taken from the
product (e.g. 12 months) and set automatically at the time of sale, or entered by
hand. The lookup tells you at a glance whether the unit is **still in warranty**.

## 4.8 Batches and expiry

Products marked **batch-tracked** (medicines, cosmetics and other dated goods)
hold stock in **batches** (lots). Each batch records its **lot number**, **expiry
date**, optional **manufacture date**, an optional **per-batch MRP** (when packs
in different batches carry different printed prices) and a **supplier reference**.
This needs the **Batches & expiry** module.

- **FEFO allocation.** When stock is issued, the system draws from the batch that
  **expires first** (First-Expiry-First-Out), then the next, and so on. A batch
  with no expiry is used last. This is decided the same way on the till offline as
  on the server, so a till with no network still picks the right batch.
- **Expired stock is blocked** from sale and transfer. For a **pharmacy** this is
  always on; for other shops it is a setting (**Batches & expiry → block expired
  sales**, on by default). A till blocks a known-expired batch offline too, by the
  expiry date, with no network needed. Expired stock can still be **written off**
  with a stock adjustment — that is how you clear it.
- **Batch MRP** overrides the product's MRP in the price ceiling check, so a batch
  with a lower printed price is never sold above that price.

## 4.9 Near-expiry alerts and the expiry calendar

A daily job raises a **near-expiry alert** for every batch that still has stock and
falls within your **near-expiry window** (**Batches & expiry → near-expiry days**,
90 by default). Each batch alerts **once per window**, so you are not pestered
daily about the same lot. The batch list can be filtered by *expiring before* a
date to give an **expiry calendar** of what to clear or return.

## 4.10 Recall trace

For a product recall, open the batch and run **recall trace**: it lists the batch's
**remaining stock by location** and **every sale** drawn from it (date and receipt
reference; the customer where the sale recorded one). This is how you reach the
right customers and pull the right stock when a lot is recalled.
