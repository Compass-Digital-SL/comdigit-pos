# 4. Stock

> **Status:** the stock ledger, levels, adjustments, the oversell policy, reorder
> points and the **serial/IMEI and warranty** features (T17) are written here.
> **Batches and expiry** (T18), **transfers and stock-takes** (T19) and **goods
> received** (T33) are added by those tasks and get their own sections.
> Screenshots are added in T45. In R1 stock is managed through the API; the
> back-office screens arrive with the catalogue UI and later tasks.

Stock is tracked as a **ledger**: every change to how much you hold is a dated,
signed **movement** (received, sold, returned, adjusted, transferred). Your
on-hand level is always the **sum of those movements** — it is derived, never
edited by hand. This means your stock history can always be replayed and
reconciled, and a correction is a new movement, never a quiet overwrite.

## 4.1 Stock levels

For each **item (variant) at a location** the system keeps:

- the **on-hand quantity** (the ledger sum);
- the **average cost** per unit (see 4.3), used for stock value and margin;
- an optional **reorder point** and **reorder quantity** (see 4.4).

A level can go **negative** if you sell more than you have on record (see 4.5) —
negative levels are listed so you can investigate.

## 4.2 Adjustments

An **adjustment** changes stock for a reason that is not a sale, transfer or
goods-received — a stock correction, a write-off, or loading your **opening
stock** when you start. Each adjustment records:

- the item, the location and the **signed quantity** (positive adds, negative
  removes);
- a **reason** (adjustment, count variance, opening);
- who made it — adjustments are **audited**.

Making adjustments needs the **Manage stock** permission (`inventory.manage`).

## 4.3 Average cost

When you receive stock at a cost, the system updates the item's **weighted-average
cost** at that location:

> new average = (old quantity × old average + received quantity × received cost) ÷
> (old quantity + received quantity)

Selling does not change the average; each sale movement keeps a **snapshot** of the
average cost at the time, so margin can be reported later. Costs are held in
**minor units** (cents) as whole numbers — never a rounded-off decimal.

## 4.4 Reorder points and low stock

Set a **reorder point** and **reorder quantity** per item and location. The
**low-stock** list shows every item at or below its reorder point, so you know
what to order and how much.

## 4.5 Overselling (selling what you don't have on record)

Because tills sell offline and several tills share stock, a sale can occasionally
take a level below zero. Your shop chooses a policy:

- **Allow and flag** (default) — the sale always goes through; the resulting
  negative level appears in the **negative-stock** list for review.
- **Warn** — an adjustment that would take stock negative is blocked online; a
  supervisor decides what to do.

At the till the same rule is applied against the last-synced stock, so selling
never waits for the network.

## 4.6 Level verification

Every night the system **recomputes** each level from the ledger and compares it
to the stored level. Any **drift** is recorded for a manager (the ledger is the
source of truth). You can also run this check on demand.

## 4.7 Serial numbers and IMEI

Items such as phones and appliances are tracked **unit by unit** by a **serial
number**; a mobile device's **IMEI** is validated (15 digits with a check digit)
when you capture it. Serials are available when the **Serials & warranty** module
is enabled.

Each serial has a **status**: in stock, sold, returned, in transit, at repair
(RMA) or written off. Registering a serial adds one unit to stock; selling it
removes one and records the sale.

- A serial **cannot be sold twice** online — the second sale is refused.
- If two tills sell the **same serial offline**, both sales stand and a **serial
  conflict** is queued for a manager to resolve (swap the serial, or reverse one
  sale).
- Each serial keeps a **history** of its status changes.

## 4.8 Warranty lookup

Look up a serial (or IMEI) to see its **warranty**: the sale it left on, the
customer, and the **warranty end date** — and whether it is still under warranty.
Warranty length comes from the product's warranty months, applied from the sale
date.

## 4.9 What's covered elsewhere

- **Batches and expiry** (lot tracking, FEFO, near-expiry) — section added in T18.
- **Transfers between locations** and **stock-takes/counts** — added in T19.
- **Goods received (GRN)** from suppliers — added in T33.
