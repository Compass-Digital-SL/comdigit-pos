/**
 * Pay screen (T23): the keyboard-first checkout that settles a cart with one or
 * more tenders, applies the core settlement (cash rounding, change, card
 * safeguards) and commits a `sale.complete` command durably to the outbox.
 */

export { PayScreen } from "./PayScreen.js";
export {
  addTender,
  type BuildSaleArgs,
  buildSaleComplete,
  makeCardTender,
  makeTender,
  paySettlement,
  receiptNumber,
  removeLastTender,
  removeTender,
  type SaleCompleteCommand,
} from "./pay-store.js";
export {
  type PayController,
  type PayDialog,
  type PayFlash,
  usePayController,
} from "./use-pay-controller.js";
