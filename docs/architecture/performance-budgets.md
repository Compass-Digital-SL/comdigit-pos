# Performance budgets

Performance is the #1 priority, alongside usability. **A change that breaks a budget does not merge.** T42 builds the full measurement suite; until then, each task measures the budgets it touches and records the result in its PR.

## Reference devices
- **Reference PC:** Celeron N4020/J4125, 4 GB RAM, Windows 10/11 64-bit. Variants with HDD and with a cheap SATA SSD.
- **Reference phone:** Android 9+, 3 GB RAM, low-end SoC (e.g. Helio G35/Unisoc T606 class).
- **Reference servers:** 2 GB / 1 vCPU (self-owned), 8 GB / 4 vCPU (cell with 25 customers).

## Budgets
| Area | Metric | Budget | Measured by |
|---|---|---|---|
| Desktop POS | Cold start → ready to scan | ≤ 2.5 s | Tauri startup marks, reference PC |
| | Scan → line added + totals updated | ≤ 50 ms p95 with **100k SKUs / 300k barcodes** | in-app perf marks, automated scan replay |
| | Product search (type → results) | ≤ 30 ms p95 | in-app perf marks |
| | Pay → receipt printing starts | ≤ 300 ms | print plugin timestamps |
| | RAM after 8 h of selling | ≤ 300 MB, no growth trend | soak test |
| Phone POS | Cold start | ≤ 3.5 s | reference phone |
| | Camera decode | ≤ 300 ms | scanner marks |
| | Tap → line added | ≤ 100 ms | in-app marks |
| | RAM | ≤ 250 MB with full catalogue | Android profiler |
| Admin (web) | Mobile LCP | ≤ 2.0 s (4G throttled, mid phone) | Lighthouse CI |
| | INP | ≤ 200 ms | Lighthouse CI / web-vitals RUM |
| | JS per route | ≤ 200 KB gzipped | bundle analyzer CI check |
| API | Reads | ≤ 150 ms p95 | k6 |
| | Writes | ≤ 300 ms p95 | k6 |
| | `sale.complete` ingest | ≤ 100 ms p95 per command | k6 + server timings |
| Sync | Pull 10k rows | ≤ 3 s on 4G | k6 + terminal timings |
| | Snapshot of 100k products | ≤ 60 s on 10 Mbps | terminal timings |
| Database | Hot queries | ≤ 50 ms p95; `EXPLAIN` uses indexes | pg_stat_statements + EXPLAIN tests |
| Reports | Standard report over 10M lines | ≤ 5 s (or async with progress) | k6 + EXPLAIN |

> **Lab vs field for Mobile LCP.** The ≤ 2.0 s target above is the **field** budget
> (real users, web-vitals RUM). The Lighthouse CI **lab** gate on `/signin` asserts
> ≤ 2.5 s: that route is forced-dynamic for the per-request CSP nonce, so it cannot
> be statically optimised, and the 4×-throttled shared GitHub runner reports LCP
> ~2.1–2.4 s with high variance for an otherwise-healthy page. The 0.5 s tolerance
> keeps the gate from flaking while still catching a true regression. Tighten it if
> the route becomes statically optimisable or moves to a dedicated runner.

## Measured results

| Area | Metric | Budget | Measured | Where |
|---|---|---|---|---|
| Desktop POS | Cold start → ready to scan | ≤ 2.5 s | _pending first reference-PC run_ | T21b cold-start bench |

> **Desktop cold start (T21b).** Measured from the shell's `pos:shell-ready`
> performance mark by the WebDriver cold-start bench
> (`scripts/pos-coldstart-bench.ps1`, asserted in `apps/pos/e2e-tauri`), run by
> the `app-e2e` job of `.github/workflows/pos-native.yml` on the Windows runner.
> The bench **fails the build** if the median exceeds 2.5 s. The number above is
> filled from the first run on the reference PC (Celeron N4020/J4125, 4 GB) with
> the 100k-product catalogue loaded; until then the gate runs on the CI runner,
> which is faster than the reference device, so a green gate there is necessary
> but not sufficient — the reference-PC figure is the one of record.

## Realistic data set (synthetic generator, T04 → T42)
100k products · 300k barcodes · 20 locations · 200 terminals (incl. phones) · 5 years of history (~10M sale lines) · 50k customers with credit and loyalty ledgers · 20k serials · 30k batches.

## Load scenarios (T42)
1. 200 terminals reconnect at once, each with **7 days of offline sales**: all accepted, no errors, server stays inside budgets for other traffic.
2. 50 terminals selling continuously for 8 h.
3. A **full cell of 25 customers** under concurrent load on 8 GB.
4. Reports over 10M lines while selling continues.
5. Low-end PC and phone with the full catalogue.

**CI:** a reduced suite runs nightly (smaller data set, scaled budgets). The full suite runs before every release and the results are attached to the release notes.

## Techniques we rely on
- **POS:** in-memory barcode/product index built on startup (typed arrays + a Map). Virtualised lists. No network in the sale path. Prepared SQLite statements.
- **API:** prepared statements, no N+1 (enforced by review + query count tests on hot routes), covering indexes leading with `tenant_id`, response compression, ETags on catalogue reads.
- **Admin:** React Server Components where useful, route-level code splitting, TanStack virtualisation, images through a resizing proxy.
