import { t } from "@comdigit/i18n";
import { useState } from "react";

/**
 * Terminal enrolment (sync-protocol §2). Accepts a pairing code (or scanned QR,
 * wired with the camera scanner from `packages/ui` in T22) and exchanges it for
 * a device credential via the injected `onEnrol`.
 */
export function EnrolmentScreen({
  onEnrol,
}: {
  onEnrol: (pairingCode: string) => Promise<void>;
}): React.JSX.Element {
  const [code, setCode] = useState("");
  const [state, setState] = useState<"idle" | "busy" | "error" | "done">("idle");

  async function submit(event: React.FormEvent): Promise<void> {
    event.preventDefault();
    setState("busy");
    try {
      await onEnrol(code.trim());
      setState("done");
    } catch {
      setState("error");
    }
  }

  return (
    <div className="pos-centre">
      <form className="pos-card" onSubmit={submit}>
        <h1>{t("pos.enrol.title")}</h1>
        <p className="pos-muted">{t("pos.enrol.subtitle")}</p>
        <label htmlFor="code">{t("pos.enrol.codeLabel")}</label>
        <input
          id="code"
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          className="pos-input"
          maxLength={8}
          autoComplete="off"
        />
        <button
          type="submit"
          className="pos-btn pos-btn--primary"
          disabled={state === "busy" || code.trim().length < 8}
        >
          {t("pos.enrol.submit")}
        </button>
        {state === "error" ? <p className="pos-error">{t("pos.enrol.error")}</p> : null}
        {state === "done" ? <p className="pos-ok">{t("pos.enrol.success")}</p> : null}
      </form>
    </div>
  );
}
