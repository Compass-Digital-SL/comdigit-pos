<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 11. Regulatory acceptance criteria

**VAT (T14, T30):**
- VAT-registered flag and **9-digit TIN**; configurable rates (18% preset, confirmed at go-live).
- **A4 tax invoice** in the revised IRD format (Gazette 2481/22, **mandatory since 1 Oct 2026**):
  - "TAX INVOICE" title.
  - Supplier and purchaser TINs.
  - Invoice date, supply date, serial number, description, quantity, value excluding VAT, VAT amount, total including VAT, payment mode.
  - **VAT-taxable items only**; exempt items go on a separate invoice.
- Invoice data stored structured, **ready for the IRD RAMIS e-invoicing API** (integration in R2).
- **Sign-off:** an accountant reviews sample invoices.

**Pharmacy (R1: T13, T14, T18, T34):**
- **NMRA maximum retail price** enforced, including offline (2025 pricing regulations).
- MRP shown on labels and receipts where required.
- Expired batches blocked; FEFO selection; near-expiry alerts.
- **Prescription-only items** need a prescription record at sale (prescriber, patient, reference) and the `pharmacy.dispense_rx` permission.
- **Controlled-drug register:** per-transaction record and register report.
- Batch recall traceability.
- **Gate:** a pharmacist or regulatory adviser signs off before a pharmacy customer goes live.

**Cosmetics:** batch/expiry tracking and alerts; labelling fields (ingredients note, origin) as custom fields.

**Records:** never deleted; retained at least as long as the statutory period (confirmed with the accountant).

**PDPA:** §9.

---

