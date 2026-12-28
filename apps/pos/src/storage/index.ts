/** Public surface of the POS local store layer (T21). */
export type { JournalEntry, StorageDriver } from "./driver.js";
export { MemoryStorageDriver } from "./memory-driver.js";
export {
  backupBeforeUpdate,
  findReceiptGaps,
  runStartupSelfCheck,
  type SelfCheckReport,
} from "./self-check.js";
