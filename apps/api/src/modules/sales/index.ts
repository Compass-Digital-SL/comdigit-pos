/**
 * The `sales` module (T23) — checkout and sale ingestion. Public surface: the
 * read routes (list/detail/receipt-gaps) and the command handlers that ingest
 * `sale.complete` and `card.tender_uncertain_resolve`. Importing this module
 * registers those handlers on the shared sync registry (as `registerDefaultHandlers`
 * seeds the stubs), so a live push of a sale is applied rather than quarantined;
 * tests register them on their own registry with {@link registerSalesHandlers}.
 */

import { registerSalesTotalsSource } from "../shifts/index.js";
import { defaultRegistry } from "../sync/index.js";
import { registerCorrectionHandlers } from "./corrections.js";
import { registerSalesHandlers } from "./ingest.js";
import { shiftSalesTotals } from "./shift-totals.js";

export {
  registerCorrectionHandlers,
  returnCompleteHandler,
  saleReverseHandler,
} from "./corrections.js";
export {
  cardResolveHandler,
  registerSalesHandlers,
  saleCompleteHandler,
} from "./ingest.js";
export { salesRoutes } from "./routes.js";
export { getSale, getSaleReturn, listReturns, listSales, receiptGaps } from "./service.js";

// Wire the live server: the sale.complete + card-resolve handlers (T23) and the
// sale.reverse + return.complete handlers (T24) replace their absence (which would
// quarantine the command) as soon as the module is loaded by routes.ts → app.ts.
// Idempotent: registering twice just overwrites the same entry.
registerSalesHandlers(defaultRegistry);
registerCorrectionHandlers(defaultRegistry);
// X/Z reports (T25) read a shift's sales totals through this source.
registerSalesTotalsSource(shiftSalesTotals);
