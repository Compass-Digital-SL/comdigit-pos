/**
 * The `inventory` module (T17) — the append-only stock ledger with derived levels
 * and weighted-average cost, the oversell policy, adjustments, reorder points, and
 * the serial/IMEI lifecycle with warranty lookup and the offline conflict queue.
 * Public surface only: its routes plus the service helpers other modules build on
 * (sales T23, GRN T33, transfers T19 call `recordMovements`; the nightly worker
 * job calls `verifyStockLevels`). Other modules import from here, never from the
 * internal `./service.js` / `./serials.js` files.
 */

export {
  allocateFefoForVariant,
  batchStock,
  createBatch,
  getBatch,
  listBatches,
  type NearExpiryAlert,
  recallTrace,
  scanNearExpiry,
} from "./batches.js";
export { inventoryRoutes } from "./routes.js";
export { queueSerialConflict, sellSerial, warrantyLookup } from "./serials.js";
export {
  getCost,
  getLevel,
  type LevelDrift,
  listLevels,
  type MovementResult,
  recordMovements,
  verifyStockLevels,
} from "./service.js";
export {
  approveStockCount,
  createStockCount,
  freezeStockCount,
  getStockCount,
  submitCountEntries,
} from "./stock-counts.js";
export { createTransfer, getTransfer, receiveTransfer, sendTransfer } from "./transfers.js";
