# 3. Products

> **Status:** the catalogue — categories, brands, units, products, variants,
> barcodes, pharmacy fields, custom fields and images (T13) — is written here.
> **Prices and tax** (T14), the **product screens** in the back office (T15) and
> **import/export** (T16) are added by those tasks; **stock and batches** are
> covered in their own chapters. Screenshots are added in T45. In R1 the catalogue
> is managed through the API; the back-office screens arrive in T15.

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
