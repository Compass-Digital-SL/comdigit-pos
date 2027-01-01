/**
 * The `payments` module (T23) — card-present payment records and their ADR-0011
 * safeguards. In R1 the only surface is the read side: the card-tender review
 * queue (the `uncertain` ones feed shift-close reconciliation in T25). Card
 * tenders are written during sale ingestion (sales/ingest.ts) and resolved by the
 * `card.tender_uncertain_resolve` command; online payment intents are R5.
 */

export { paymentsRoutes } from "./routes.js";
export {
  listCardTenders,
  type ShiftCardTransaction,
  settleUncertainCardTender,
  shiftCardTransactions,
} from "./service.js";
