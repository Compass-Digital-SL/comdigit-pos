---
id: T14
title: Pricing, tax, MRP, discount and loyalty-earn engine
milestone: M3
fix_version: v0.3
size: L
components: [core, api]
labels: [compliance, offline, module-pricing]
depends_on: [T13]
prerequisites: []
jira: TBD
branch: feature/<jira>-pricing-tax-engine
---
# T14 — Pricing, tax, MRP, discount and loyalty-earn engine

## Goal
One pure-TypeScript engine in `packages/core` calculates every price, discount, tax and loyalty earn, identically on the POS (offline) and the server. It is property-tested and enforces VAT and NMRA MRP rules.

## Read first
- docs/adr/0008, 0018
- docs/architecture/regulatory.md (VAT-1..3, PH-2), sync-protocol.md (C10)

## Scope
**In:**
- `packages/core`:
  - `money` (bigint minor units, allocation without loss);
  - `qty` (milli);
  - `rates` (ppm);
  - `rounding` (half-up/half-even, cash rounding to 1/5/10 LKR configurable).
- `pricing`:
  - price resolution: variant × price level × location × unit × customer level, with effective dates;
  - unit conversion pricing.
- `tax`: tax classes and rates with effective dates; inclusive and exclusive; per-line calculation; the documented rounding order (line → tax → order discount allocation → rounding); invoice tax summary by rate.
- `discounts`: line %/amount, order %/amount allocated pro-rata to lines; role limits (from T09) returning `requires_override`.
- **MRP cap:** the final unit price after discounts and tax can't exceed the MRP for pharmacy items; violations return a hard error (no override).
- `loyalty.earn`: amount-based with category multipliers and exclusions (the programme config arrives in T32; this is the calculation).
- `cartTotals(cart, context)`: the single function used by POS and server.
- Server: price lists API (price levels, location prices), tax class settings, VAT registration + TIN.

**Out:** promotions/coupons (R2), loyalty redemption (T32).

## Deliverables
- `packages/core/src/{money,qty,rates,rounding,pricing,tax,discounts,loyalty,cart}/*` with 100% branch coverage on core.
- The `pricing` API module; contracts.

## Acceptance criteria
- [ ] Property tests (fast-check): totals equal the sum of lines; allocation never loses or creates a cent; inclusive ↔ exclusive round-trip within the documented rounding; MRP never exceeded.
- [ ] Golden test cases reviewed against hand-calculated VAT invoices (18% inclusive and exclusive, mixed exempt).
- [ ] Engine runs ≤ 1 ms for a 50-line cart on the reference PC (benchmark).
- [ ] No floating-point arithmetic for money anywhere in core (lint rule bans `Number` ops on Money type).
- [ ] Discounts above role limit return `requires_override`.
- [ ] The same inputs give identical results in Node and in the browser/Tauri webview (test runs in both).

## Tests
- Unit, property and golden tests; a cross-runtime test in Vitest browser mode.

## Docs to update
- docs/manuals/customer/03-products-and-prices.md (price levels, tax, discounts, MRP)
- docs/architecture/regulatory.md (VAT rows → evidence)
