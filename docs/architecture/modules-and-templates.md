# Modules and templates

See ADR-0017. The registry lives in `packages/modules`. A module is usable only if it is **licensed and enabled**. It is checked in the API route guard, the admin navigation and the POS feature registry.

## R1 module catalogue
| Module id | Depends on | Adds |
|---|---|---|
| `pos-core` | — | Selling, tenders (cash, card standalone, QR, bank), shifts, receipts, voids, reversals, returns |
| `mobile-pos` | pos-core | Phone POS terminals, camera scanning, Bluetooth printing |
| `digital-receipts` | pos-core | WhatsApp share / wa.me, SMS intent, gateway SMS, hosted receipt link |
| `multi-location` | — | More than one location; location prices; location-scoped roles |
| `transfers` | multi-location | Stock transfers send → in transit → receive |
| `stock-take` | — | Full/partial counts, variance approval |
| `variants` | — | Variant attributes (size, colour, shade) and matrices |
| `units-conversion` | — | Decimal quantities, units and conversions (box ↔ piece, m ↔ cm, kg ↔ g) |
| `price-levels` | — | Retail/wholesale/trade price levels; customer-assigned level |
| `serials-warranty` | — | Serial/IMEI capture and lifecycle; warranty terms and lookup |
| `batches-expiry` | — | Batch/lot, expiry, FEFO, expiry alerts, recall trace |
| `quotations-invoices` | — | Quotations → sale; A4 tax invoices; delivery notes |
| `customers` | — | Customer profiles, history, PDPA tools |
| `customer-credit` | customers | Credit limits, on-account sales, debtor payments, statements, aging |
| `loyalty` | customers | Points earn/redeem, tiers, expiry, loyalty liability |
| `purchasing` | — | Suppliers, purchase orders |
| `grn` | purchasing | Goods received notes, cost updates, serial/batch capture |
| `supplier-returns` | grn | Returns to supplier incl. expired stock |
| `payables-basic` | purchasing | Supplier balances and payments (basic) |
| `pharmacy` | batches-expiry, customers | Rx records, controlled-drug register, MRP enforcement, pharmacist role |
| `advanced-reports` | — | Margin, valuation, loss prevention, scheduled exports |

Always on (not licensable): identity, tenancy, access, settings, catalog (basic), inventory (basic), audit, sync, printing.

## Module definition (shape)
```ts
defineModule({
  id: 'customer-credit',
  dependsOn: ['customers'],
  permissions: ['credit.sale', 'credit.over_limit', 'credit.payment', 'credit.adjust'],
  settings: z.object({ defaultLimit: money(), allowOfflineCredit: z.boolean().default(true) }),
  posFeatures: ['tender.account'],
  nav: [{ path: '/customers/credit', label: 'nav.credit', permission: 'credit.payment' }],
  reports: ['debtor-aging', 'customer-statement'],
})
```

## R1 templates
| Template | Modules preset | Notable settings |
|---|---|---|
| General retail | pos-core, digital-receipts, variants, customers, loyalty | Oversell allow & flag |
| Fancy/gift items | pos-core, digital-receipts, variants, loyalty, customers | Label printing on GRN |
| Mobile phones & accessories | pos-core, digital-receipts, serials-warranty, customers, customer-credit, quotations-invoices, loyalty | IMEI required for phone categories; warranty slips |
| Computers & accessories | pos-core, digital-receipts, serials-warranty, quotations-invoices, customers, customer-credit, purchasing, grn | Serial required for configured categories |
| Hardware/building | pos-core, units-conversion, price-levels, customers, customer-credit, quotations-invoices, purchasing, grn | Decimal qty; delivery notes; wholesale level |
| Electrical | pos-core, units-conversion, serials-warranty, price-levels, customers, customer-credit | Cable by metre |
| Electronics | pos-core, serials-warranty, variants, quotations-invoices, customers, customer-credit | Warranty slips |
| Cosmetics | pos-core, digital-receipts, variants, batches-expiry, customers, loyalty | Shade/size variants; near-expiry 90 days; gift sets as bundles |
| Pharmacy | pos-core, batches-expiry, pharmacy, customers, purchasing, grn, supplier-returns | FEFO; expired block; MRP cap; Rx required for Rx-only; pharmacist role |

`mobile-pos` and `multi-location`/`transfers`/`stock-take` are added per customer according to the licence.

Each template also presets: tax classes (VAT 18% standard, exempt), units, roles, keymap, receipt/invoice templates, sample categories, report favourites. Templates are YAML files in `packages/modules/templates/` and are **tested by T38 provisioning tests**.
