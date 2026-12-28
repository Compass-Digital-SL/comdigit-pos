/**
 * Default desktop POS keymap (pos-keymap.md).
 *
 * This is the single source of truth the registry builds from. The shell (T21)
 * registers every action; the selling screen (T22) and pay screen (T23) wire the
 * handlers. Keeping the full map here lets the build-time conflict check cover
 * the whole surface now, and lets `F1` show an accurate overlay from day one.
 *
 * Label keys resolve against `@comdigit/i18n` (`pos.action.*`). `F1` is locked:
 * the help overlay must always be reachable, so it may not be remapped.
 */

import type { ActionDef } from "./registry.js";

export const DEFAULT_KEYMAP: readonly ActionDef[] = [
  // --- Selling screen ---
  {
    id: "cart.confirm",
    labelKey: "pos.action.confirm",
    scopes: ["selling"],
    defaultBinding: "Enter",
  },
  {
    id: "cart.cancel",
    labelKey: "pos.action.cancel",
    scopes: ["selling"],
    defaultBinding: "Escape",
  },
  {
    id: "cart.lineUp",
    labelKey: "pos.action.lineUp",
    scopes: ["selling"],
    defaultBinding: "ArrowUp",
  },
  {
    id: "cart.lineDown",
    labelKey: "pos.action.lineDown",
    scopes: ["selling"],
    defaultBinding: "ArrowDown",
  },
  { id: "cart.qtyInc", labelKey: "pos.action.qtyInc", scopes: ["selling"], defaultBinding: "+" },
  { id: "cart.qtyDec", labelKey: "pos.action.qtyDec", scopes: ["selling"], defaultBinding: "-" },
  {
    id: "help.overlay",
    labelKey: "pos.action.help",
    scopes: ["selling"],
    defaultBinding: "F1",
    locked: true,
  },
  {
    id: "customer.attach",
    labelKey: "pos.action.attachCustomer",
    scopes: ["selling"],
    defaultBinding: "F2",
  },
  {
    id: "cart.changeQty",
    labelKey: "pos.action.changeQty",
    scopes: ["selling"],
    defaultBinding: "F3",
  },
  {
    id: "line.priceOverride",
    labelKey: "pos.action.priceOverride",
    scopes: ["selling"],
    defaultBinding: "F4",
    permission: "price.override",
  },
  {
    id: "line.discount",
    labelKey: "pos.action.lineDiscount",
    scopes: ["selling"],
    defaultBinding: "F5",
    permission: "discount.line",
  },
  { id: "sale.hold", labelKey: "pos.action.holdRecall", scopes: ["selling"], defaultBinding: "F6" },
  {
    id: "sale.return",
    labelKey: "pos.action.return",
    scopes: ["selling"],
    defaultBinding: "F7",
    permission: "sales.refund",
  },
  {
    id: "sale.priceCheck",
    labelKey: "pos.action.priceCheck",
    scopes: ["selling"],
    defaultBinding: "F8",
  },
  {
    id: "line.void",
    labelKey: "pos.action.voidLine",
    scopes: ["selling"],
    defaultBinding: "F9",
    permission: "sales.void_line",
  },
  {
    id: "order.discount",
    labelKey: "pos.action.orderDiscount",
    scopes: ["selling"],
    defaultBinding: "F10",
    permission: "discount.order",
  },
  {
    id: "sale.reverse",
    labelKey: "pos.action.reverse",
    scopes: ["selling"],
    defaultBinding: "F11",
    permission: "sales.reverse",
  },
  { id: "sale.pay", labelKey: "pos.action.pay", scopes: ["selling"], defaultBinding: "F12" },
  {
    id: "command.palette",
    labelKey: "pos.action.commandPalette",
    scopes: ["selling"],
    defaultBinding: "Ctrl+K",
  },
  {
    id: "terminal.lock",
    labelKey: "pos.action.lock",
    scopes: ["selling"],
    defaultBinding: "Ctrl+L",
  },
  {
    id: "cash.noSale",
    labelKey: "pos.action.noSale",
    scopes: ["selling"],
    defaultBinding: "Ctrl+D",
    permission: "cash.no_sale",
  },
  {
    id: "sale.reprint",
    labelKey: "pos.action.reprint",
    scopes: ["selling"],
    defaultBinding: "Ctrl+P",
    permission: "sales.reprint",
  },
  {
    id: "sale.voidAll",
    labelKey: "pos.action.voidSale",
    scopes: ["selling"],
    defaultBinding: "Ctrl+Shift+V",
    permission: "sales.void",
  },
  {
    id: "shift.menu",
    labelKey: "pos.action.shiftMenu",
    scopes: ["selling"],
    defaultBinding: "Alt+S",
    permission: "shift.open",
  },

  // --- Pay screen ---
  { id: "pay.cash", labelKey: "pos.action.payCash", scopes: ["pay"], defaultBinding: "C" },
  { id: "pay.card", labelKey: "pos.action.payCard", scopes: ["pay"], defaultBinding: "K" },
  { id: "pay.qr", labelKey: "pos.action.payQr", scopes: ["pay"], defaultBinding: "Q" },
  { id: "pay.bank", labelKey: "pos.action.payBank", scopes: ["pay"], defaultBinding: "B" },
  {
    id: "pay.onAccount",
    labelKey: "pos.action.payOnAccount",
    scopes: ["pay"],
    defaultBinding: "A",
  },
  { id: "pay.loyalty", labelKey: "pos.action.payLoyalty", scopes: ["pay"], defaultBinding: "L" },
  { id: "pay.exact", labelKey: "pos.action.payExact", scopes: ["pay"], defaultBinding: "X" },
  {
    id: "pay.removeTender",
    labelKey: "pos.action.removeTender",
    scopes: ["pay"],
    defaultBinding: "Backspace",
  },
  { id: "pay.complete", labelKey: "pos.action.complete", scopes: ["pay"], defaultBinding: "Enter" },
  {
    id: "pay.back",
    labelKey: "pos.action.payBackToSale",
    scopes: ["pay"],
    defaultBinding: "Escape",
  },
];
