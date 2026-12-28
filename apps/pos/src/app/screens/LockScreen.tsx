import { t } from "@comdigit/i18n";
import { useState } from "react";
import { useRuntime } from "../runtime-context.js";

/**
 * PIN unlock screen (pos-keymap.md `Ctrl+L`, ADR-0009). Verifies offline against
 * the local {@link PinStore} and enforces the {@link PinGuard} lockout. On a
 * shared terminal the PIN identifies the cashier (fast switch).
 */
export function LockScreen({
  verify,
  onUnlocked,
}: {
  /** Returns the matched cashier id, or undefined on a wrong PIN. */
  verify: (pin: string) => Promise<string | undefined>;
  onUnlocked: (cashierId: string) => void;
}): React.JSX.Element {
  const runtime = useRuntime();
  const [pin, setPin] = useState("");
  const [message, setMessage] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    const now = Date.now();
    const status = runtime.pinGuard.status(now);
    if (status.lockedOut) {
      const seconds = Math.ceil(((status.lockedUntil ?? now) - now) / 1000);
      setMessage(t("pos.lock.lockedOut", { seconds }));
      return;
    }
    setBusy(true);
    try {
      const cashierId = await verify(pin);
      if (cashierId) {
        runtime.pinGuard.recordSuccess();
        runtime.sessionLock.unlock(cashierId, Date.now());
        setPin("");
        setMessage("");
        onUnlocked(cashierId);
      } else {
        const next = runtime.pinGuard.recordFailure(Date.now());
        setPin("");
        setMessage(
          next.lockedOut
            ? t("pos.lock.lockedOut", {
                seconds: Math.ceil(((next.lockedUntil ?? 0) - Date.now()) / 1000),
              })
            : t("pos.lock.wrongPin", { remaining: next.remainingAttempts }),
        );
      }
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pos-centre">
      <form className="pos-card" onSubmit={submit}>
        <h1>{t("pos.lock.title")}</h1>
        <label htmlFor="pin">{t("pos.lock.pinLabel")}</label>
        <input
          id="pin"
          type="password"
          inputMode="numeric"
          autoComplete="off"
          // biome-ignore lint/a11y/noAutofocus: a POS lock screen should take focus immediately for keyboard-first entry.
          autoFocus
          value={pin}
          onChange={(e) => setPin(e.target.value)}
          className="pos-input"
        />
        <button
          type="submit"
          className="pos-btn pos-btn--primary"
          disabled={busy || pin.length < 4}
        >
          {t("pos.lock.submit")}
        </button>
        {message ? <p className="pos-error">{message}</p> : null}
      </form>
    </div>
  );
}
