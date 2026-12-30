/** Public surface of the POS scanner + product index (T22). */
export {
  DEFAULT_MAX_INTER_KEY_MS,
  DEFAULT_MIN_SCAN_LENGTH,
  DEFAULT_TERMINATORS,
  type HidKeyEvent,
  type HidResult,
  HidScannerDetector,
  type HidScannerOptions,
} from "./hid.js";
export {
  type IndexBarcode,
  type IndexMatch,
  type IndexUnit,
  type IndexVariant,
  ProductIndex,
  tokenize,
} from "./product-index.js";
