/**
 * The `shifts` module (T25) — cashier shifts, the cash ledger, X/Z figures and the
 * card settlement match. Public surface: the routes, the `shift.*` handlers, and the
 * ledger functions the sales module posts drawer cash through.
 */

import { defaultRegistry } from "../sync/index.js";
import { registerShiftHandlers } from "./handlers.js";

export { registerShiftHandlers } from "./handlers.js";
export { type CashPosting, linkToShift, postCash, type ShiftLink } from "./ledger.js";
export { registerSalesTotalsSource } from "./report.js";
export { shiftsRoutes } from "./routes.js";

registerShiftHandlers(defaultRegistry);
