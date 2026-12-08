<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 4. Architecture: microservices? No

- **A modular monolith**:
  - **Modules:** identity, tenancy, access, licensing/settings, catalog, pricing, inventory (incl. batches and serials), purchasing, sales, payments, shifts, customers/credit, loyalty, pharmacy, reporting, notifications/receipts, integrations, sync, audit, platform, files.
  - **Boundaries:** each module owns its routes, services and tables, and talks to others only through interfaces or outbox events (enforced by lint).
  - **Roles:** one image with roles (`api`, `worker`).
- **Why not microservices:** they would multiply containers and RAM on every customer's server for no benefit at this scale.
- **Single source of truth:** every client goes through the API into that customer's Postgres. No client touches the database directly.

---

