/**
 * The `inventory` module (T17) — the append-only stock ledger with derived
 * levels and weighted-average cost, adjustments, reorder points, the oversell
 * policy, level verification, and the serial/IMEI lifecycle with warranty lookup
 * and the sync conflict queue. Public surface only: its routes, the
 * `recordMovements` engine (used by sales T23, transfers T19, GRN T33), the level
 * reader, the serial helpers and the nightly `verifyStockLevels` job. Other
 * modules import from here, never from `./service.js` internals.
 */
export { inventoryRoutes } from "./routes.js";
export {
  getLevel,
  type MovementInput,
  recordMovements,
  registerSerial,
  sellSerial,
  verifyStockLevels,
} from "./service.js";
