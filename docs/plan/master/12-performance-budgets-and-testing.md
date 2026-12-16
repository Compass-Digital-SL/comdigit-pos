<!-- Locked master plan section (index: ../MASTER-PLAN.md). Change only through an ADR amendment. -->
## 12. Performance budgets and realistic testing

| Area | Budget |
|---|---|
| Desktop POS (reference PC) | Cold start ≤ 2.5 s; scan → line + total ≤ 50 ms p95 with **100k SKUs / 300k barcodes**; search ≤ 30 ms; pay → print ≤ 300 ms; RAM ≤ 300 MB |
| Phone POS (3 GB Android) | Cold start ≤ 3.5 s; camera decode ≤ 300 ms; tap → line ≤ 100 ms; full catalogue loaded; ≤ 250 MB RAM |
| Admin | Mobile LCP ≤ 2.0 s; INP ≤ 200 ms; ≤ 200 KB gzipped JS per route |
| API (2 GB self-owned / 8 GB cell with 25 customers) | Reads ≤ 150 ms p95; writes ≤ 300 ms p95 |
| Sync and DB | Pull of 10k rows ≤ 3 s; hot queries ≤ 50 ms p95 |

**Realistic test suite (T42):**
- **Generator:** 100k products, 300k barcodes, 20 locations, 200 terminals (including phones), 5 years of history (~10M sale lines), 50k customers with credit and loyalty ledgers, 20k serials, 30k batches.
- **Scenarios:**
  - 200 terminals reconnecting at once, each holding **7 days of offline sales**.
  - 50 terminals selling continuously for 8 h.
  - A **full cell of 25 customers** under concurrent load.
  - Reports over 10M lines.
  - Low-end PC and phone with the full catalogue.
- A reduced suite runs nightly in CI; the full suite runs before each release.

---

