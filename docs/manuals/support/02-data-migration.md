# 2. Data migration

> **Status:** the **import/export tooling** and the **stock cut-over procedure**
> are written here (T16). The catalogue entity adapters (categories, products,
> variants, barcodes, prices) ship now; the **opening-balance** adapters (stock,
> serials, batches, customer credit, loyalty) plug into the same framework and
> wizard as their modules land (T17/T18/T31/T32). Screenshots are added in T45.

Moving a new customer's data in is step 5 of the onboarding playbook. The goal is
to get the shop selling within hours, with a **validation report** proving the data
is clean and an **auditable** record of what was loaded.

## 2.1 The tools

The back office has an **Import / export** screen (always available — it is part of
the onboarding spine, not a licensed module). Access is governed by two
permissions, both **audited**:

- `data.import` — upload and commit imports.
- `data.export` — export data out of the instance.

The Owner, Admin and Manager roles hold both by default.

Files are **CSV** or **Excel (XLSX)**. Everything in between — column mapping,
validation, the dry run, idempotent re-runs — is format-independent.

## 2.2 Entities and natural keys

| Entity | Natural key (identifies a row) | References (by code / SKU) |
|---|---|---|
| Categories | `code` | parent category `code` |
| Products | `sku` | category / brand / tax-class / base-unit **code** |
| Variants | `sku` | product `sku` |
| Barcodes | `code` (the barcode) | variant `sku`, unit `code` |
| Prices | `variant sku` + `price level code` | variant `sku`, price level `code` |

All references are by **human-stable code / SKU**, never internal id, so an export
round-trips: export → edit in Excel → import.

Import them in dependency order: **categories → products → variants → barcodes →
prices** (a product may reference a category; a barcode references a variant; and
every product automatically gets a default variant whose SKU equals the product
SKU, so simple shops can skip the variants step).

## 2.3 The import workflow

1. **Download the template** for the entity (correct headers + one example row).
2. **Upload** the filled file and **map columns** (defaults match the template).
   Save the mapping to reuse for the next file from the same source system.
3. **Dry run.** Every row is validated; the report shows valid / error / in-file
   duplicate counts and a table of problems (**row number, column, reason**).
   *No data is changed.* Format problems (missing required value, a non-numeric
   price) and referential problems (an unknown category code) are both reported.
4. **Commit.** Only the valid rows are written, in the background, with a progress
   count. The commit is **idempotent**: a row whose natural key already exists is
   **updated**, so re-running the same file never duplicates. This lets you commit,
   fix a handful of rejected rows, and commit again safely.

Money columns (prices, MRP) are parsed to **integer minor units** with no
floating-point arithmetic. Prices are written to the price list; opening stock,
credit and loyalty balances (when those adapters are enabled) are written as
**ledger opening entries**, never as edited balances.

## 2.4 Export

Choose an entity and a format and download its current rows. Every exported cell
that begins with `=`, `+`, `-` or `@` is prefixed with a quote so a spreadsheet
shows it literally and **never executes it as a formula** (CSV-injection safe).
Exports are audited.

## 2.5 Stock cut-over procedure

Opening stock is the riskiest part of go-live because the shop is still trading on
the old system while you count. Follow this sequence so the opening quantities are
true as of a single instant.

1. **Freeze.** Pick a cut-over time (typically close of business). From that
   instant, **stop recording sales, purchases and adjustments in the old system**.
   No stock movement happens during the count.
2. **Count.** Do a full physical count of stock on hand per location (and per
   serial / batch where tracked). Record it into the opening-stock template.
3. **Load the catalogue first.** Make sure products, variants and barcodes are
   already imported and verified (steps 2.2–2.3) — opening stock references them by
   SKU, so they must exist first.
4. **Import opening stock** (dry run → review → commit). Opening quantities are
   written as **opening ledger movements**, so every later sale and adjustment
   derives from them; the balance is never hand-edited.
5. **Verify.** Spot-check a sample of items: the on-hand quantity in the new system
   must match the physical count. Export stock and reconcile against the count
   sheet. Investigate any difference before go-live.
6. **Go live.** Begin selling on COMDIGIT POS. Decommission the old system (keep a
   read-only copy for reference).

If the count takes longer than the freeze window allows, count in sections and
freeze each section as it is counted, or count after hours. The invariant is
simple: **no un-recorded movement between the counted instant and go-live.**

## 2.6 Migrating from another system

There is no per-vendor import code. Export the data out of the old system to CSV,
then use **column mapping** (and a saved mapping) to line its columns up with the
COMDIGIT templates. The dry-run report is your guide to what still needs cleaning.
