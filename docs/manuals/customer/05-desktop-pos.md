# 05 — Desktop POS

The till application for Windows PCs. It runs offline first: once set up, it
keeps selling through internet outages and power cuts, and catches up with the
back office when the connection returns.

## Install

1. Download the **COMDIGIT POS** installer from the link Compass Digital gave you
   and run it. It installs per machine; accept the Windows prompt.
2. Launch **COMDIGIT POS** from the Start menu. A PC on Windows 10 or 11 (64-bit)
   is required.

> On a tablet or phone, there is no app to install — open the POS web address in
> the browser and "Add to Home screen". It works the same way offline.

## Enrol this terminal

A terminal must be paired to your shop before it can sell.

1. In the back office, open **Terminals → Add terminal**. You get an 8-character
   **pairing code** (and a QR code) that is valid for 10 minutes.
2. On the POS, type the pairing code on the **Enrol this terminal** screen and
   press **Enrol** (or scan the QR).
3. The terminal downloads your products, prices and settings. This one-time
   download can take up to a minute on a slow line; selling is ready as soon as
   it finishes.

## Sign in with a PIN

Cashiers sign in with a **4–6 digit PIN**, checked on the terminal itself — it
works with no internet. After several wrong tries the PIN is locked for a short
time.

- **Lock the terminal:** press **Ctrl + L** (or **Switch cashier** in the header).
- **Auto-lock:** the terminal locks itself after a few idle minutes.
- **Switch cashier:** lock, then the next cashier enters their own PIN. On a
  shared till the PIN identifies who is serving.

## The sync indicator

The top-right badge shows the connection and how much is waiting to sync:

| Badge | Meaning |
|---|---|
| **All synced** (green) | Online, nothing pending |
| **N unsynced (age)** (amber) | Online or offline, N sales still to upload |
| **Offline** (red) | No connection — selling continues normally |
| **Update required** | The app must update; it keeps selling meanwhile |
| **Terminal revoked** | This terminal was removed; it uploads what it can, then clears its data |

## Keyboard shortcuts

The desktop POS is keyboard-first. Press **F1** at any time for the live list of
shortcuts (it always matches your terminal, including any custom keys). Common
ones: **F12** pay, **F7** return, **F11** reverse a sale, **Alt + S** shift menu,
**Ctrl + D** no sale, **Ctrl + P** reprint, **Ctrl + L** lock.

To change a key, open **Keyboard shortcuts** in the header, press **Change** next
to an action, then press the new key. A key already used by another action is
refused. **F1** (help) cannot be changed.

## Selling

The selling screen is built around one **scan / search box** that always has the
focus, so you can scan or type without clicking anything.

### Add an item

- **Scan** a barcode: the item drops onto the sale and the totals update instantly.
  Scanning the same plain item again just adds to its quantity.
- **Search**: start typing a name or code. A list appears; use **↑ / ↓** to pick
  and **Enter** to add. Type part of several words to narrow it (e.g. `pan ext`).
- **Quantity up front**: type a number, a `*`, then scan or search — `3*` then a
  scan adds three. Decimals are allowed where the item is sold that way (`2.75*`
  for 2.75 m of cable).

### Change a line

Use **↑ / ↓** to select a line, then:

| Key | Action |
|---|---|
| **+ / −** | Add or remove one of the selected line |
| **F3** | Set the quantity (and the selling unit, e.g. piece or box). Decimals are allowed only for items sold that way |
| **F4** | Override the unit price (see below) |
| **F5** | Discount this line |
| **F9** | Void (remove) this line |
| **F10** | Discount the whole sale |
| **F8** | Price check — look up a price without adding it |
| **F6** | Hold the sale or recall a held one |
| **F2** | Attach a customer |
| **Ctrl + K** | Command palette — search every action |

### Price overrides and discounts

A price override (**F4**) or a discount (**F5** / **F10**) above your role's limit
needs a **manager override**: a manager enters their PIN to authorise it once, and
the override is recorded against the sale for the audit log. For a medicine with a
maximum retail price (MRP), the price can **never** be set above the MRP — not even
with an override.

### Customers, credit and loyalty (F2)

Search a customer by phone, or quick-add a new one. Once attached, the sale uses
their price level, and the panel shows their available credit and the loyalty
points this sale will earn. Credit and loyalty balances are the last-synced
figures while you are offline.

### Serial / IMEI items

For a serialised item (e.g. a phone), a capture box opens: scan or type the
**serial / IMEI** for each unit and press **Enter**. An IMEI is checked for the
correct format, and a serial already sold (as far as the terminal knows) is
refused. You cannot take payment until every unit's serial is captured.

### Batches, expiry and FEFO

For a batch-tracked item the terminal picks the **earliest-expiry batch first
(FEFO)** automatically. You can choose batches manually, but an **expired batch
can never be sold** — this is enforced on the terminal, offline, for pharmacy
items (and whenever your shop turns the block on).

### Prescription (Rx) items

An Rx-only medicine opens a **prescription** form: prescriber, patient, reference
and date (and an optional photo). You must hold the dispensing permission (or get
a manager override), and the sale cannot be paid until the prescription is
recorded.

### Taking payment (F12)

Press **F12** to open the pay screen. It shows the **payable** (cash-rounded when
cash is involved), the **remaining** balance and any **change** due. Add one or
more tenders with single keys:

- **C** cash · **K** card · **Q** QR · **B** bank transfer · **A** on account ·
  **L** loyalty points · **X** exact (tenders the remaining amount in cash).
- **Backspace** removes the last tender; **Esc** goes back to the sale;
  **Enter** completes the payment once the balance is covered.

Change is only ever given in **cash**, and only from over-tendered cash — a card
or QR overpayment never shows as change. A **split payment** (e.g. part card,
part cash) is just several tenders.

**Card machine procedure.** Card payments go through your **standalone bank
machine**, not the POS. After the bank machine approves, enter the **approval
code** and the card's **last 4 digits** so the sale carries proof of the payment.
If those are missing, a **manager override** is required to accept the card. If
the machine's result is unclear, choose **Result unknown**: the sale records the
card as *uncertain* and it is settled at end-of-day review — the payment cannot be
completed while a card tender is still uncertain.

**On account / loyalty.** Charging **on account** or redeeming **loyalty points**
needs a customer attached (F2). Offline, credit over the customer's last-synced
limit needs a manager override, and point redemption is capped by your shop's
offline allowance.

**If the terminal crashes after a card was approved.** The approved card is saved
before the sale is finalised, so the sale **cannot be abandoned** — on return you
must either **complete** it or **void** the card on the bank machine and enter the
void reference. This prevents a customer being charged for a sale that never
recorded.

When you complete, the sale is saved on the terminal immediately (so a crash never
loses it) and uploads with the next sync.

## Undoing a sale

Every way to undo a sale is a **new, linked transaction** — the original sale is
never erased or edited. Each undo is permission-checked and written to the audit
log, and each reverses stock, serials, batches, loyalty and credit correctly,
online or offline.

### Void a sale in progress (Ctrl + Shift + V)

Before payment, press **Ctrl + Shift + V** to clear the whole cart and start
again. If items had already been scanned, the void is recorded for the audit log;
an empty cart clears silently.

### Reverse a completed sale (F11)

Use **Reverse** to undo an entire finished sale — for example a mistaken
transaction. Press **F11**, then find the sale by scanning its receipt, typing the
receipt number, or picking it from the recent list.

- Reversing needs the **Reverse sale** permission and a **reason**. Without the
  permission, a manager enters their PIN to authorise it once (recorded for the
  audit log).
- The reversal puts **stock back** on the exact batches and serials, reverses the
  **tenders** (cash back out of the drawer; a **card void reference** is required
  for a card sale), and reverses any **loyalty** earned/redeemed and **account
  credit**.
- The original sale is marked **Reversed** and a reversal slip is produced.
- **Offline:** reversing a sale that was rung up on **another terminal** follows
  your shop's offline rule — it is either blocked until you are online, or allowed
  with a manager override and a manually entered reference.

### Return and refund (F7)

Use **Return** for a customer bringing goods back. Press **F7**, then scan the
original **receipt barcode**, or do a **blind return** without a receipt (this
needs permission).

- Return **part** of a sale — choose the quantity per line. You can never return
  more than was sold, counting every earlier return of that receipt.
- For each returned line choose **restock** (goods go back into sellable stock) or
  **write-off** (damaged goods — no stock is added back).
- Choose the **refund method**: cash, **card refund** (a reference is required),
  **store credit** to the customer's account, or **loyalty points**. You can split
  a refund across methods.
- A returned **serial / IMEI** item is either returned to stock or marked for
  **RMA**.

### Exchanges

An exchange is simply a **return followed by a new sale** in the same flow: take
the goods back with **F7**, then ring up the replacement items and take payment (or
refund the difference) as usual.

## Shifts and cash

Every sale belongs to a **shift** on one terminal. Open a shift before the first
sale of the day and close it when you count the drawer. Press **Alt + S** for the
shift menu.

### Open a shift

Press **Alt + S** and enter the **opening float** (the cash already in the drawer)
and the **business date**. Every sale, return and cash movement in the shift takes
that business date, even if the shift runs past midnight or the terminal clock is
wrong. You cannot take payment, reverse a sale or make a return without an open
shift.

### Paid in, paid out and no sale

- **Paid in / Paid out** (shift menu): record cash you add to or take from the
  drawer that is not a sale. A **reason** is required.
- **No sale** (**Ctrl + D**): records that the drawer was opened without a sale.

Each needs its own permission. Without it, a manager enters their PIN. All of them
are written to the audit log.

### X report

The **X report** in the shift menu shows the shift so far: sales, tax, discounts,
each tender, refunds, voids, no-sales and the **expected cash**. Because it shows
the expected cash, it needs the **Reconcile a shift** permission or a manager's PIN.

### Close a shift

1. Finish, hold or void the current sale, then choose **Close shift**.
2. **Count the drawer.** Enter how many of each note and coin you have. The POS
   does not show the expected amount at this point.
3. **Check the cards** (below). This step appears before the result.
4. The **Z report** shows expected cash, counted cash and the difference. Print it
   or save it as a PDF. It cannot be changed afterwards.

Expected cash is the float, plus cash taken, less change, less cash refunds, plus
paid in, less paid out.

### End-of-day card check

Print the settlement report on the bank machine. Then, for each transaction on it,
enter the **approval code**, **amount** and **last 4 digits**, or import the bank's
**CSV** file. Enter the **total** printed on the report as well.

The POS pairs each line with a card payment that has the same approval code, amount
and last 4 digits. It then lists what is left:

- **Not on the bank report:** the POS has a card payment the bank does not.
- **Not on the POS:** the bank has a transaction the POS does not.

If you have no report, tick **No bank report**. The shift still closes, and the
back office shows that its cards were not checked.

### Review shifts in the back office

Open **Sales → Shifts**. Use **Show** to list only shifts with **cash differences**
over your limit, with **card items to resolve**, or with **cards not checked**. Open a shift to see or print its
Z report, and to **resolve** each open card item:

- **Result unknown:** choose *Approved by the bank* or *Voided on the card machine*.
- **Not on the bank report / Not on the POS:** write what you found.

A note is always required, and the decision is written to the audit log.

**Sales → Cash movements** opens on the **no-sale** list. An entry marked **Not
authorised** was recorded by someone without the permission.

The cash difference limit is a setting of the POS module (LKR 100.00 by default).

### Everything works offline

Scanning, searching, totals, discounts, serials, batches and Rx capture all run
with no connection. Sales queue on the terminal and upload when the line returns;
the sync badge shows how many are waiting.

See also: [update & recovery](../support/06-update-recovery.md).
