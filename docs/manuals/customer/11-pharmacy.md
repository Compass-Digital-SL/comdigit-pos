# 11. Pharmacy

Features for a pharmacy customer, covering the National Medicines Regulatory
Authority (NMRA) rules. This page grows as pharmacy features ship; for now it
covers **batches and expiry**, which a pharmacy must have switched on.

## 11.1 Batches and expiry

Every medicine is **batch-tracked**: stock is held in **batches** (lots), each with
its **lot number** and **expiry date** (and, where you record them, a manufacture
date, a per-batch printed price and the supplier reference). The general stock
manual covers how batches work for every shop (see [Stock → Batches and
expiry](04-stock.md#48-batches-and-expiry)); the rules below are the ones a
pharmacy must follow.

- **Dispense oldest first (FEFO).** When you sell or transfer, the system draws
  from the batch that **expires first**, so stock leaves in expiry order and less
  is wasted.
- **Expired medicines cannot be sold or transferred.** For a pharmacy this block
  is **always on** and cannot be switched off. It applies on the till **offline**
  too — a till checks the expiry date itself, with no network needed. Expired
  stock is cleared with a **write-off** adjustment, which is recorded.
- **Printed price (MRP) per batch.** When packs from different batches carry a
  different printed maximum retail price, record the price on the batch; that
  batch is then never sold above its own printed price.

## 11.2 Near-expiry alerts

A daily check raises an **alert** for any batch with stock left that is within your
**near-expiry window** (90 days by default, configurable under **Batches & expiry →
near-expiry days**). Each batch alerts **once per window**, so you get a single,
timely heads-up to return or clear a lot — not a daily repeat. Use the batch list,
filtered by *expiring before* a date, as an **expiry calendar**.

## 11.3 Recall trace

When a medicine is recalled, open the affected batch and run **recall trace**. It
shows the batch's **remaining stock by location** and **every sale** drawn from the
batch (date and receipt reference, and the customer where one was recorded), so you
can withdraw the stock and contact the affected customers.
