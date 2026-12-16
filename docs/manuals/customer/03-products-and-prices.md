# 3. Products

> **Status:** the catalogue — categories, brands, units, products, variants,
> barcodes, pharmacy fields, custom fields and images (T13) — **prices, tax,
> discounts and the MRP cap** (T14), the **back-office catalogue screens** (T15,
> §3.14) and **import/export** (T16, §3.15) are written here; **stock and
> batches** are covered in their own chapters. Screenshots are added in T45.

Everything you sell is a **product**. A product belongs to your shop only — another
shop never sees it. Products are **archived, never deleted**, so your sales history
always keeps the item it was sold against.

## 3.1 How the catalogue is organised

- **Category** — groups products (e.g. "Skincare", "Cables"). Categories form a
  **tree**: a category can sit under a parent. A category can be marked as a
  **medicine** category, which turns on the pharmacy rules below.
- **Brand** — the manufacturer or label.
- **Unit** — how you sell the item: each (piece, box) or by measure (kg, m, l). A
  measure unit allows **decimal quantities** (1.5 kg).
- **Tax class** — the item's tax treatment (standard, exempt, zero-rated). The
  rates themselves are set up with pricing.
- **Product** — the item itself: a code (**SKU**), name, category, brand, base
  unit and a set of flags (below).
- **Variant** — a version of a product, such as a shade or size. Every product has
  at least one variant; a simple product has exactly one.
- **Barcode** — a scannable code on a variant. A variant can have **several**
  barcodes, including a separate barcode for a box versus a single piece.

## 3.2 Product options (flags)

Each product carries switches that decide how it behaves. Some are only available
when the matching feature is turned on for your shop:

| Option | What it does | Needs the feature |
|---|---|---|
| Track serial / IMEI | Captures a serial at sale | Serials & warranty |
| Track batch | Captures batch and expiry | Batches & expiry |
| Sell by decimal | Allows 1.5 kg etc. | Units & conversion |
| Warranty | Months and type (manufacturer/seller) | Serials & warranty |
| Prescription only (Rx) | Needs a prescription at sale | Pharmacy |
| Controlled schedule | Marks a controlled drug | Pharmacy |

If a feature is not part of your plan, its option is not accepted — the catalogue
only lets you store what your shop is licensed to use.

## 3.3 Units and conversions

A **conversion** tells the system how one unit relates to another — for example
**1 box = 12 pieces**. Conversions let you buy in boxes and sell in pieces. The
system checks your conversions make sense: a factor must be a whole number of
thousandths, a unit cannot convert to itself, and the set cannot contain a **loop**
(e.g. box → piece → box), which would make quantities ambiguous.

## 3.4 Barcodes

- Scanning a barcode finds the exact variant and unit, so a box scan adds a box and
  a piece scan adds a piece.
- A barcode is **unique within your shop** — the same code cannot point at two
  products.
- If an item has no barcode, the system can **generate an internal barcode** for
  it (a standard EAN-13 beginning with `2`, reserved for in-shop use), which you can
  print on a shelf label.

## 3.5 Pharmacy products

When the **Pharmacy** feature is on and a product is in a **medicine** category, the
product must carry its pharmacy details: generic name, strength, dosage form, pack
size, NMRA registration number and the **Maximum Retail Price (MRP)**. The MRP is
the ceiling the item may be sold at; selling above it is blocked at the till, even
offline. (Expiry, FEFO and the controlled-drug register are covered in the stock and
pharmacy chapters.)

## 3.6 Custom fields

You can add your own fields to products or variants — for example "Country of
origin" or "Ingredients". Each field has a type (text, number, yes/no, a list of
choices, or a date); a field marked **required** must be filled in before the
product can be saved.

## 3.7 Product images

You can upload a product photo (JPEG, PNG, GIF or WebP). The system checks the file
is really an image and within the size limit — **SVG and other non-image files are
rejected** — and stores it against the product. A product can have several images,
one marked as the main image.

## 3.8 Search

Product search matches on **name and SKU**, ignores accents (searching "cafe" finds
"Café"), and ranks the closest matches first. Archived products are left out. Search
stays fast even with a very large catalogue.

## 3.9 Prices and price levels

A **price** is the selling price of a variant, held as a whole number of cents (no
rounding errors, ever). You can keep more than one price for the same item and let
the system pick the right one at the till:

- **Price level** — e.g. Retail, Wholesale, Trade. A level price applies when the
  sale is made at that level. (Needs the **Price levels** feature.)
- **Location** — a different price at a particular shop. (Needs **Multiple
  locations**.)
- **Unit** — a price for a selling unit (e.g. a box) distinct from the base unit.
  If you have not set a box price, the system works it out from the base price and
  the conversion. (Needs **Units & conversion**.)
- **Customer level** — a price for a customer tier (arrives with customers, T31).
- **Effective dates** — each price has a start, and optionally an end. The system
  always uses the price in force at the time of sale.

When several prices could apply, the **most specific** one wins (a customer-level
price beats a price-level price, which beats a location price, and so on), and the
most recently started price breaks a tie.

## 3.10 Tax and VAT

- Your shop is set as **VAT-registered** or not, with your **9-digit TIN** (a
  registered shop must have one).
- Each **tax class** (set on the product) has a **rate** with effective dates —
  the standard preset is **18%**; exempt and zero-rated classes are 0%.
- You choose whether your prices are **tax-inclusive** (the shelf price already
  contains the tax) or **tax-exclusive** (tax is added at the till). Tax is worked
  out **per line** and summarised by rate on the invoice.

## 3.11 Discounts

A discount can be a **percentage** or a **fixed amount**, applied to a **line** or
to the **whole order**. An order discount is shared across the lines in proportion
to their value, so each line's tax stays correct and not a cent is lost. Every role
has a **discount ceiling**; a discount above an operator's ceiling is not refused —
it is flagged as needing a **manager override** (see Users & roles).

## 3.12 Cash rounding

Because the smallest coin can be larger than one cent, the **cash total** can be
rounded to the nearest 1, 5 or 10 rupees (your choice). Only cash tenders are
rounded; card and other tenders are charged the exact amount.

## 3.13 The MRP cap (pharmacy)

For a medicine with a **Maximum Retail Price**, the final price per unit — after
every discount and tax — can **never exceed the MRP**. This is a hard stop at the
till, offline included: there is no override. A discount can bring the price below
the MRP, never a surcharge above it.

## 3.14 Managing the catalogue in the back office

The **Catalog** section of the back office is where you set all of the above up on
screen. It works on a phone, a tablet and a desktop.

- **Products list.** Every product, searchable by name or SKU as you type. Filter
  by category, show or hide archived items, and select several rows to **archive
  them** or **move them to another category** in one go. The list stays fast even
  with a very large catalogue.
- **Product editor.** Open a product (or press **New**, or `N`) to edit it across
  tabs: **General** (code, name, category, brand, tax class, base unit and the
  option flags above), **Variants**, **Barcodes** (type one, or **scan** it with
  the camera, or **generate** an internal one), **Prices** (one per level, location
  or unit, with a start date), **Pharmacy** (only for a pharmacy shop), **Custom
  fields** and **Images**. A field or tab only appears when your shop is licensed
  for it — a retail shop never sees the pharmacy fields.
- **Supporting lists.** Separate screens manage **categories** (shown as a tree),
  **brands**, **units**, **tax classes**, **price levels** and **custom-field
  definitions**.
- **Keyboard.** `Ctrl+K` opens the command palette and reaches every catalogue
  screen and action; `N` starts a new item and `/` jumps to search. Every screen
  can be worked without a mouse.

### Phone quick-add and price lookup

Two screens are built for the shop floor:

- **Quick add** — point the camera at a barcode, type a **name** and a **price**,
  and tap **Save**. The product, its barcode and a base price are created in one
  step, so a new item can be added from the floor in well under a minute.
- **Price lookup** — scan a barcode to see the product and its price straight away,
  without opening the full editor.

Validation problems from the server (for example a duplicate SKU or a missing
required field) are shown **next to the field** they concern, so a correction is
obvious.

## 3.15 Importing and exporting (bulk)

The **Import / export** screen (in the back office) moves the catalogue in and out
in bulk — handy when you first set up the shop, or when you receive a price list
from a supplier. It handles **CSV** and **Excel (XLSX)** files.

**Entities you can import or export:** categories, products, variants, barcodes and
prices. References between them use the human-readable **code / SKU** (a product's
category code, a barcode's variant SKU), so a file you export can be edited and
imported straight back.

**How an import works:**
1. **Pick what you're importing** (e.g. Products) and **download the template** — a
   file with the right column headings and one example row.
2. Fill the template with your data (one row per item) and **choose the file**.
3. **Map the columns** if your headings differ from the template — for each field,
   say which column in your file to read it from. You can **save a mapping** and
   reuse it next time.
4. The importer runs a **dry run**: it checks every row and shows a report —
   how many rows are valid, how many have problems, and a table of problems with
   the **row number, column and reason**. **Nothing is changed yet.**
5. Fix any bad rows in your file (and re-upload) or go ahead and **commit** — only
   the valid rows are written. A large file is imported in the background with a
   **progress** count.

**Re-running is safe.** Rows are matched by their natural key (a product's SKU, a
category's code, a barcode), so importing the same file again **updates** the
existing items instead of creating duplicates. This means you can import, fix a few
rows, and import again without making a mess.

**Exports are safe to open in Excel.** Any cell that begins with a character a
spreadsheet would treat as a formula (`=`, `+`, `-`, `@`) is neutralised, so a
malicious or accidental "formula" in your data can never run when the file is
opened.

> **Opening balances** (stock on hand, serial numbers, batches with expiry, and
> customer credit / loyalty opening balances) are imported the same way once those
> modules are in place. They are always written as **ledger opening entries** —
> never as an edited balance — so the history stays correct. See the support
> manual's **Data migration** chapter for the stock cut-over procedure.
