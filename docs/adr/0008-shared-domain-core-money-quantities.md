# ADR-0008: Shared domain core; money and quantity representation
- **Status:** Accepted
- **Date:** 2026-12-04

## Context
The POS calculates totals offline, and the server must recompute exactly the same numbers to validate them. Floating-point money and duplicated logic cause disputes and reconciliation failures.

## Decision
- `packages/core` is **pure TypeScript with no IO**, imported by the API, the desktop POS, the phone POS and the admin. It owns:
  - money arithmetic and rounding (line, tax, cash rounding);
  - price resolution (price levels, location prices, unit conversion);
  - tax (VAT inclusive and exclusive, exemptions, per-line rates, TIN validation);
  - the MRP cap;
  - discounts with permission limits;
  - loyalty earn and redeem calculation;
  - receipt and document numbering;
  - barcode parsing (EAN/UPC/Code128, internal prefixes).
- **Money:** integer **minor units** (cents), held in TypeScript as `bigint` or a safe-integer branded type, plus an ISO currency code (default `LKR`). Postgres type `bigint`.
- **Quantities:** `numeric(14,3)` in Postgres. In TypeScript, a fixed-point integer of thousandths (`qty_milli`), so decimal kg/m/l quantities never use floats.
- **Rates:** basis points or parts per million as integers. VAT 18% is stored as `180000` ppm.
- **Rounding rules:** defined once in core, with a documented order of operations (line → discount → tax → total → cash rounding). Covered by property tests (fast-check) and golden-file tests that the server reuses.
- The server ingests a sale by **recomputing it with core**. A mismatch beyond 0 minor units flags the sale. Sales made under the terminal's price snapshot are accepted as recorded (ADR-0007).

## Consequences
- One implementation, no drift. Core changes must keep backward-compatible behaviour for N-1 terminals, or be gated by a protocol version.
- Developers must never use `number` for money. A lint rule and a branded type enforce it.

## Alternatives considered
- **Decimal libraries everywhere:** slower in hot POS paths and easy to misuse. Integers are simpler.
