import { t } from "@comdigit/i18n";
import { Link, Outlet } from "@tanstack/react-router";
import { useCallback, useEffect, useState } from "react";
import { chordFromEvent } from "../keymap/index.js";
import { KeymapOverlay } from "./components/KeymapOverlay.js";
import { StatusIndicator } from "./components/StatusIndicator.js";
import { useRuntime } from "./runtime-context.js";
import { LockScreen } from "./screens/LockScreen.js";

/**
 * The shell frame (T21): header + status, the routed screen, the lock overlay
 * and the `F1` keymap overlay. Global keyboard handling resolves through the
 * keymap registry so lock (`Ctrl+L`) and help (`F1`) work from anywhere and
 * honour remaps.
 */
export function ShellFrame(): React.JSX.Element {
  const runtime = useRuntime();
  const [locked, setLocked] = useState(runtime.sessionLock.isLocked());
  const [overlay, setOverlay] = useState(false);

  // Auto-lock on idle.
  useEffect(() => {
    if (locked) return;
    const id = setInterval(() => {
      if (runtime.sessionLock.enforceAutoLock(Date.now())) setLocked(true);
    }, 5_000);
    return () => clearInterval(id);
  }, [locked, runtime]);

  const onKeyDown = useCallback(
    (event: KeyboardEvent) => {
      const action = runtime.keymap.resolve("selling", chordFromEvent(event));
      if (action === "help.overlay") {
        event.preventDefault();
        setOverlay((o) => !o);
        return;
      }
      if (overlay && event.key === "Escape") {
        setOverlay(false);
        return;
      }
      if (locked) return;
      if (action === "terminal.lock") {
        event.preventDefault();
        runtime.sessionLock.lock();
        setLocked(true);
      } else {
        runtime.sessionLock.touch(Date.now());
      }
    },
    [runtime, locked, overlay],
  );

  useEffect(() => {
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [onKeyDown]);

  const verify = useCallback((pin: string) => runtime.pinStore.identify(pin), [runtime]);

  // Safe mode (ADR-0006): the startup self-check found a corrupt DB and started
  // a fresh store so selling continues; surface it until the next clean launch.
  const selfCheck = runtime.lastSelfCheck();

  return (
    <div className="pos-shell">
      <header className="pos-header">
        <span className="pos-header__title">{t("pos.shell.title")}</span>
        <nav className="pos-header__nav">
          <Link to="/settings/keymap" className="pos-btn">
            {t("pos.keymap.title")}
          </Link>
          <button
            type="button"
            className="pos-btn"
            onClick={() => {
              runtime.sessionLock.beginCashierSwitch();
              setLocked(true);
            }}
          >
            {t("pos.lock.switch")}
          </button>
        </nav>
        <StatusIndicator />
      </header>

      {selfCheck?.safeMode ? (
        <div className="pos-banner pos-banner--warn" role="alert" data-safe-mode="true">
          <strong>{t("pos.safeMode.title")}</strong> {t("pos.safeMode.body")}
        </div>
      ) : null}

      <main className="pos-main">
        <Outlet />
      </main>

      {overlay ? <KeymapOverlay onClose={() => setOverlay(false)} /> : null}
      {locked ? (
        <div className="pos-lock-layer">
          <LockScreen verify={verify} onUnlocked={() => setLocked(false)} />
        </div>
      ) : null}
    </div>
  );
}
