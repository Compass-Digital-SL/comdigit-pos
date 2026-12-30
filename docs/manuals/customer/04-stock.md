# 4. Stock

> **Status:** the stock ledger, levels, weighted-average cost, adjustments,
> reorder points and the **serial/IMEI and warranty** features (T17) are written
> here, along with **batches and expiry** (T18) and **transfers and stock-takes**
> (T19). **Goods received** (T33) gets its own section. Screenshots are added in T45.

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

## 4.11 Transfers between locations

A **transfer** moves stock from one location to another, with an **in-transit**
state so the stock is never counted twice while it is on the road. Open
**Inventory → Transfers → New transfer**, pick the **from** and **to** locations,
scan or type each product and quantity, and save a **draft**. A transfer moves
through four stages:

- **Draft** — you are still building the list; nothing has left the source yet.
- **Sent** — the stock leaves the source location and becomes **in transit**. A
  serial or IMEI item is marked in-transit, so it cannot be sold at either end
  while it travels. An expired batch is refused at this step.
- **Received** — the destination confirms what arrived. You can receive **less**
  than was sent (short delivery); the outstanding quantity stays in transit until
  it arrives or the transfer is closed.
- **Closed** — the transfer is finished. If less arrived than was sent, closing
  asks for a **discrepancy reason** and records the shortfall as a loss (it is
  written to the audit log).

If your role covers only one location, you can create, send and cancel transfers
**from** it, and receive and close transfers **to** it. You can see both. A serial or
IMEI item can be sent only while it is in stock at the source.

A draft can be **cancelled** before it is sent. Use the **transfer note** button to
open a printable dispatch/receive note (print it or save it as a PDF from your
browser) to travel with the goods.

The **transfers** module must be enabled for your store; without it the screen is
hidden and the stock stays put.

## 4.12 Stock-takes (counting stock)

A **stock-take** counts what is physically on the shelf and compares it against
what the ledger expects, so you can correct drift. Open **Inventory → Stock-takes
→ New stock-take**, choose the **location** and a **scope** — the **whole**
location, or just one **category** or **brand** — and save a draft. A stock-take
moves through:

- **Draft** — set up, not yet counting.
- **Counting** — **freeze** takes a snapshot of the expected quantities and opens
  counting. Count by **scanning** each item: a desktop scanner or phone keyboard
  (type the code, press Enter) or the **phone camera** ( **Camera scan** ). Every
  scan adds **one**; adjust any line's number by hand if you need to. Several
  people can count at once and their tallies add up. If you submit twice, a product
  you scan again **continues from your earlier number**. If a product is **not on
  the shelf**, enter its code and set the number to **0**. In a category or brand
  count, products outside it are refused: remove them from your list and submit
  again. Sales made **after a product is counted** are preserved. Do not sell or
  receive a product between the freeze and counting it, or the difference will be
  wrong; count before opening if you can.
- **Review** — submit your count and send it for review. The **variance** report
  shows, per item, the expected quantity, the counted quantity and the difference
  (short in red, over in green). Products nobody counted are marked **Not counted**.
- **Approved** — a manager **approves the variance**. Only then is stock adjusted
  to match the count, as ledger movements, and the approval is written to the
  audit log. **Products nobody counted keep their stock**, unless the manager ticks
  the box to set them to zero. The person counting cannot approve their own count — approving a
  variance is a separate, manager-level permission — so counting and sign-off stay
  separate.

The **stock-take** module must be enabled for your store.
