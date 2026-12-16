# Regulatory requirements (Sri Lanka)

Approach: ADR-0018. **Rules are configuration**, with presets verified by a professional at go-live. This doc lists the requirements each task must meet. **Every rate, format and date here must be re-confirmed by the named professional before a customer goes live.**

## 1. VAT and tax invoices
**Sources:** Inland Revenue Department (IRD). Revised tax invoice format per Gazette 2481/22, mandatory from 1 Oct 2026. RAMIS e-invoicing API (pilot).

| Req | Detail | Task |
|---|---|---|
| VAT-1 | Tenant VAT registration flag; supplier **TIN (9 digits)** validated | T14 |
| VAT-2 | Configurable VAT rates with effective dates (preset: standard 18%, exempt, zero-rated) | T14 |
| VAT-3 | Prices inclusive or exclusive per tenant; tax computed per line in `packages/core`, rounding per documented rule | T14 |
| VAT-4 | **A4 tax invoice** with: title "TAX INVOICE"; supplier name, address and TIN; purchaser name, address and TIN (where registered); invoice date; date of supply; serial number; description; quantity; value excluding VAT; VAT rate and amount; total including VAT; mode of payment | T30, T37 |
| VAT-5 | **Only VAT-taxable items** on a tax invoice; exempt items are invoiced separately (the system splits automatically) | T30 |
| VAT-6 | Tax invoice serial numbers are unique, sequential and never reused; cancellation by credit/debit note | T30 |
| VAT-7 | Invoice data stored **structured** (JSON matching the RAMIS fields), ready for the API in R2 | T30 |
| VAT-8 | VAT report per period: output VAT by rate, exempt sales, credit notes | T35 |
| VAT-9 | POS receipts for non-registered or retail sales show the configured tax lines; a tax invoice can be issued from a POS sale on request | T29, T30 |
| VAT-10 | **Sign-off:** an accountant reviews sample invoices and the VAT report | T30, T46 |

**Evidence (T14):** VAT-1/2/3 are implemented. The tenant VAT registration flag and
9-digit TIN live in `pricing_settings` (API `PATCH /pricing/settings`; a registered
tenant must supply a 9-digit TIN — rule enforced server-side). Rates with effective
dates live in `tax_rates` (preset 18% / exempt / zero-rated seeded by
`seedPricingBaseline`). Inclusive/exclusive pricing and per-line tax with the
documented rounding order are computed in `@comdigit/core` (`tax.ts`, `cart.ts`),
shared by the POS (offline) and the server, and covered by golden hand-calculated
invoices and fast-check property tests (`packages/core/src/cart.golden.test.ts`,
`cart.property.test.ts`). The A4 gazette-format invoice (VAT-4..7) and the VAT report
(VAT-8) build on this structured output in T30/T35.

## 2. Personal Data Protection Act No. 9 of 2022 (PDPA)
Core provisions in force from **1 Jan 2027**. The customer is the **controller**; Compass is a **processor** for Compass-hosted customers and when doing support.

| Req | Detail | Task |
|---|---|---|
| PDP-1 | Personal data minimised (customers: name, phone, optional email/address/TIN/birthday) | T31 |
| PDP-2 | Consent flags: marketing SMS/WhatsApp/email; purpose recorded with timestamp | T31, T32 |
| PDP-3 | Data subject tools: export (JSON/PDF), rectify, **delete-or-anonymise** (transactions kept, personal fields anonymised) | T31 |
| PDP-4 | Retention settings: anonymise inactive customers after N years (configurable) | T31 |
| PDP-5 | Access to personal data audited (exports, bulk views) | T09, T31 |
| PDP-6 | Security measures per `security.md` | all |
| PDP-7 | Breach procedure: processor notifies controller without undue delay (incident-response.md) | T43 |
| PDP-8 | Compliance pack: processor agreement, privacy notice template for shops, DPIA, DPO guidance, records of processing | T43 |
| PDP-9 | **Hosting location:** Sri Lankan host, or abroad only after a **legal review of cross-border transfer rules**. This is an R1 go-live gate. | T43, T46 |

## 3. Pharmacy (NMRA)
**Sources:** National Medicines Regulatory Authority Act No. 5 of 2015 and related regulations, including maximum retail price regulations for medicines.

| Req | Detail | Task |
|---|---|---|
| PH-1 | Product pharmacy attributes: generic name, brand, strength, dosage form, pack size, NMRA registration no., Rx-only flag, controlled schedule | T13 |
| PH-2 | **MRP** per product (and per batch if packs differ); **selling above MRP is impossible**, offline included (core rule + terminal check) | T13, T14, T22 |
| PH-3 | MRP shown on shelf labels and receipts where required | T27, T37 |
| PH-4 | Batch, expiry, FEFO allocation; **expired batches blocked** at sale and in transfers | T18, T22 |
| PH-5 | Near-expiry alerts (configurable days) and expiry report | T18, T35 |
| PH-6 | **Rx-only items** need a prescription record at sale: prescriber, patient, date, reference/image; permission `pharmacy.dispense_rx` | T22, T34 |
| PH-7 | **Controlled-drug register:** append-only per-transaction record (in/out, balance), printable register report | T34 |
| PH-8 | **Recall trace:** given a batch, list all sales/customers and remaining stock by location | T18, T34 |
| PH-9 | Pharmacist role; who-dispensed recorded on each Rx sale | T09, T34 |
| PH-10 | MRP violation report (attempted overrides, imports above MRP) | T34 |
| PH-11 | **Sign-off:** a pharmacist or regulatory adviser reviews the checklist before a pharmacy customer goes live | T34, T46 |

**Evidence (T14):** PH-2's MRP cap is enforced in `@comdigit/core` (`cart.ts`):
for a line with an MRP, the final per-unit price after all discounts and tax may
not exceed the MRP — a hard `MrpExceededError` with no override, computed the same
offline on the POS and online on the server. Property-tested at the boundary
(`cart.property.test.ts`: the MRP set to the computed unit price passes; one cent
below throws). MRP itself is stored per product (`pharmacy_attributes`, T13); the
terminal-side enforcement on the selling screen is T22.

## 4. Cosmetics
- Batch/expiry tracking and near-expiry alerts (T18).
- Labelling fields (ingredients note, country of origin, importer) as **custom fields** preset by the cosmetics template (T38).

## 5. Records retention
- Transactional records are never deleted (data-model.md).
- The statutory retention period is confirmed with the accountant (T30), and archival/export procedures are documented in the support manual (T45).
