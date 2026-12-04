# ADR-0018: Regulatory compliance: VAT invoices, PDPA, NMRA
- **Status:** Accepted
- **Date:** 2026-12-04

## Context
R1 serves Sri Lankan retailers, including VAT-registered businesses and pharmacies. The rules that apply:
- The revised **VAT tax invoice format** (Gazette 2481/22) has been **mandatory since 1 Oct 2026**.
- The IRD is piloting an **e-invoicing API (RAMIS)**.
- The core provisions of the **Personal Data Protection Act No. 9 of 2022** come into force on **1 Jan 2027**.
- The **NMRA** sets maximum retail prices for medicines (pricing regulations 2025) and regulates pharmacies.

## Decision
- **Regulatory rules are configuration and data, not hard-coded constants.** Rates, required fields and formats live in versioned settings with presets. A professional verifies them at go-live.
- **VAT:**
  - Tenant VAT registration flag and 9-digit TIN.
  - Configurable rates (18% preset), inclusive and exclusive pricing.
  - **A4 tax invoice in the gazette format:** "TAX INVOICE" title; supplier and purchaser TINs; dates; serial number; description; quantity; value excluding VAT; VAT; total; payment mode.
  - **Only VAT-taxable items** on a tax invoice; exempt items go on a separate invoice.
  - Invoice data stored structured, ready for the RAMIS API (integration in R2).
  - An accountant signs off before go-live.
- **PDPA:**
  - The customer is the **controller**; Compass is a **processor** for Compass-hosted customers and during support.
  - Product features: consent flags, data subject export/rectify/delete-or-anonymise, retention settings, audit of access.
  - T43 delivers the compliance pack: processor agreement, privacy notice, DPIA, DPO guidance, breach procedure, records of processing.
  - Hosting in a Sri Lankan data centre, or abroad only after a **legal review of cross-border transfer** (an R1 go-live gate).
- **Pharmacy (NMRA):**
  - MRP stored per product (and batch where applicable) and **enforced at sale, offline included**.
  - Expired batches blocked; FEFO selection.
  - Prescription-only items need a prescription record and the `pharmacy.dispense_rx` permission.
  - Controlled-drug register and batch recall trace.
  - A pharmacist or regulatory adviser signs off before a pharmacy customer goes live.
- **Records retention:** transactional data is never deleted; it is retained at least as long as the statutory period confirmed by the accountant.

## Consequences
- Each regulated area has a named human sign-off gate in the task acceptance criteria (T30, T34, T43, T46).
- When rules change, presets are updated in a release; tenants get the change through configuration migration, not code forks.

## Alternatives considered
- **Hard-coding today's rates and formats:** brittle, since Sri Lankan rules changed several times in 2025–2026. Rejected.
