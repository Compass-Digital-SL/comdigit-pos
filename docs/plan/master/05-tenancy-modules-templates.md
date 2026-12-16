<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 5. Tenancy, modules, templates and zero-dev delivery

- **Hierarchy:** Tenant → Locations → Terminals (desktop **and phones**) → Shifts. Users get memberships with roles scoped to locations.
- **Multi-tenant capable code:** a database normally holds one tenant. The Compass demo database holds many, and a franchise owner could run several businesses in one.
- **Customisation ladder (never fork per customer):**
  1. Template.
  2. Module toggles, within the licence.
  3. Settings: tenant → location → terminal.
  4. Branding and document designer.
  5. Custom fields.
  6. API integration.
  7. A genuinely new need becomes a generic module in core.
  - Tenant config as YAML (export/import) makes deliveries repeatable.

**R1 modules:**
- **Core and stock:** `pos-core`, `mobile-pos`, `digital-receipts`, `multi-location`, `transfers`, `stock-take`, `variants`.
- **Industry-specific:** `units-conversion`, `price-levels`, `serials-warranty`, `batches-expiry`.
- **Sales and customers:** `quotations-invoices`, `customers`, `customer-credit`, `loyalty`.
- **Purchasing:** `purchasing`, `grn`, `supplier-returns`, `payables-basic`.
- **Pharmacy and reporting:** `pharmacy` (requires `batches-expiry`), `advanced-reports`.

**R1 templates (9):**

| Template | Presets |
|---|---|
| General retail | variants, customers, loyalty |
| Fancy/gift items | variants, loyalty, labels |
| Mobile phones & accessories | serials-warranty (IMEI), customer-credit, quotations, loyalty |
| Computers & accessories | serials-warranty, quotations-invoices, customer-credit, purchasing+grn |
| Hardware/building | units-conversion, price-levels, customer-credit, quotations-invoices, delivery notes, purchasing+grn |
| Electrical | units-conversion, serials-warranty, price-levels, customer-credit |
| Electronics | serials-warranty, variants, quotations-invoices, customer-credit |
| **Cosmetics** | variants (shade/size), batches-expiry, loyalty, gift sets (bundles) |
| **Pharmacy** | batches-expiry (FEFO), pharmacy (NMRA), purchasing+grn, supplier-returns, customers |

**Roles and permissions:**
- A granular permission catalogue: `sales.void`, `sales.reverse`, `sales.refund`, `price.override`, `cash.no_sale`, `credit.over_limit`, `loyalty.adjust`, `pharmacy.dispense_rx`, and so on.
- System roles: Owner, Admin, Manager, Cashier, Stock Keeper, Accountant, Pharmacist. Admins can create custom roles.
- **Admins invite and manage users** and set PINs.
- On the POS, a manager override (supervisor PIN, audited).
- Support impersonation needs customer consent, is time-boxed and audited.

---

