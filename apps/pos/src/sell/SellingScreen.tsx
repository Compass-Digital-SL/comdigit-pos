/**
 * The desktop selling screen (T22).
 *
 * Layout: an always-focused scan/search box, the cart, a totals panel and the
 * shortcut hints; dialogs mount above it. Two window-level keyboard handlers wire
 * it up:
 *   - **actions** — resolves a chord through the keymap registry (honouring
 *     remaps) and dispatches it, unless a dialog owns the keys or the scan box
 *     already handled the key (result navigation, Enter);
 *   - **HID scan** — feeds every keystroke to the scanner detector so a barcode
 *     read while focus is on a dialog field (or nowhere) is still recognised and
 *     routed, which is what lets the screen work "even when focus is elsewhere".
 *
 * `help.overlay` (F1) and `terminal.lock` (Ctrl+L) are owned by the shell frame
 * (T21); this screen deliberately leaves them alone.
 */

import { t } from "@comdigit/i18n";
import { useCallback, useEffect, useRef } from "react";
import { useRuntime } from "../app/runtime-context.js";
import { chordFromEvent } from "../keymap/index.js";
import { PayScreen } from "../pay/index.js";
import { HidScannerDetector } from "../scanner/hid.js";
import { CartView, ScanBox, ShortcutHints, TotalsPanel } from "./components.js";
import { DialogHost } from "./dialogs.js";
import { useSellController } from "./use-sell-controller.js";

/** Actions the shell frame handles; the selling screen must not also dispatch them. */
const SHELL_OWNED = new Set(["help.overlay", "terminal.lock"]);
/** Actions the scan box handles directly (Enter confirms, Escape clears). */
const BOX_OWNED = new Set(["cart.confirm", "cart.cancel"]);
/** Single printable keys that must not hijack typing in the scan box. */
const PRINTABLE_ACTIONS = new Set(["cart.qtyInc", "cart.qtyDec"]);

export function SellingScreen(): React.JSX.Element {
  const runtime = useRuntime();
  const controller = useSellController();
  const scanRef = useRef<HTMLInputElement>(null);
  const detectorRef = useRef<HidScannerDetector | null>(null);
  if (detectorRef.current === null) {
    detectorRef.current = new HidScannerDetector({ terminators: ["Enter"] });
  }

  const dialogOpen = controller.dialog.kind !== "none";

  // Keep the scan box focused whenever no dialog is open and we are not paying.
  useEffect(() => {
    if (!dialogOpen && !controller.payOpen) scanRef.current?.focus();
  }, [dialogOpen, controller.payOpen]);

  // --- Action handler ------------------------------------------------------
  const onAction = useCallback(
    (event: KeyboardEvent) => {
      if (event.defaultPrevented) return; // the scan box / a dialog handled it
      if (controller.payOpen) return; // the pay screen owns the keyboard (pay scope)
      if (controller.dialog.kind !== "none") return; // dialogs own their keys
      const actionId = runtime.keymap.resolve("selling", chordFromEvent(event));
      if (!actionId || SHELL_OWNED.has(actionId) || BOX_OWNED.has(actionId)) return;
      // Don't hijack a printable key the cashier is typing into the scan box.
      if (PRINTABLE_ACTIONS.has(actionId)) {
        const box = scanRef.current;
        if (box && document.activeElement === box && box.value !== "") return;
      }
      event.preventDefault();
      controller.dispatch(actionId);
    },
    [runtime, controller],
  );

  // --- HID scan handler ----------------------------------------------------
  const onScanKey = useCallback(
    (event: KeyboardEvent) => {
      const result = detectorRef.current?.push({ key: event.key, timeStampMs: event.timeStamp });
      if (result?.kind !== "scan") return;
      // When the scan box is focused, its own Enter submits the scanned value.
      if (document.activeElement === scanRef.current) return;
      event.preventDefault();
      void controller.routeScan(result.code);
    },
    [controller],
  );

  useEffect(() => {
    window.addEventListener("keydown", onScanKey);
    window.addEventListener("keydown", onAction);
    return () => {
      window.removeEventListener("keydown", onScanKey);
      window.removeEventListener("keydown", onAction);
    };
  }, [onScanKey, onAction]);

  const flash = controller.flash;

  if (controller.payOpen && controller.totals) {
    return (
      <PayScreen
        draft={controller.state.draft}
        totals={controller.totals}
        onDone={(completed) => controller.closePay(completed)}
      />
    );
  }

  return (
    <div className="pos-sell">
      <div className="pos-sell__main">
        <ScanBox controller={controller} inputRef={scanRef} />
        {flash ? (
          <p className={`pos-sell__flash pos-sell__flash--${flash.tone}`} role="status">
            {t(flash.message, flash.vars ?? {})}
          </p>
        ) : null}
        <CartView controller={controller} />
        <ShortcutHints />
      </div>
      <TotalsPanel controller={controller} />
      <DialogHost controller={controller} />
    </div>
  );
}
