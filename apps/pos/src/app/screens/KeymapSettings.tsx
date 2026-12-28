import { t } from "@comdigit/i18n";
import { useState } from "react";
import { chordFromEvent, KeymapConflictError, type KeymapScope } from "../../keymap/index.js";
import { useRuntime } from "../runtime-context.js";

/**
 * Per-terminal keymap remap (pos-keymap.md). Press "Change", then press the new
 * key; a conflicting binding is refused and the old one is kept. Locked actions
 * (e.g. `F1`) cannot be remapped. Persisting the diff is wired to settings in T38.
 */
export function KeymapSettings({
  onPersist,
}: {
  onPersist?: (overrides: Readonly<Record<string, string>>) => void;
}): React.JSX.Element {
  const runtime = useRuntime();
  const [listeningFor, setListeningFor] = useState<string | null>(null);
  const [error, setError] = useState<string>("");
  // Bump to re-render after an in-place registry mutation.
  const [, force] = useState(0);
  const refresh = () => force((n) => n + 1);

  function capture(actionId: string, event: React.KeyboardEvent): void {
    event.preventDefault();
    if (["Control", "Alt", "Shift", "Meta"].includes(event.key)) return; // wait for a real key
    const chord = chordFromEvent(event);
    try {
      runtime.keymap.setBinding(actionId, chord);
      setError("");
      onPersist?.(runtime.keymap.diffFromDefaults());
    } catch (err) {
      if (err instanceof KeymapConflictError) {
        setError(t("pos.keymap.conflict", { action: err.existingActionId }));
      } else {
        setError(String(err));
      }
    } finally {
      setListeningFor(null);
      refresh();
    }
  }

  const scopes: KeymapScope[] = ["selling", "pay"];

  return (
    <div className="pos-settings">
      <h1>{t("pos.keymap.title")}</h1>
      {error ? <p className="pos-error">{error}</p> : null}
      {scopes.map((scope) => (
        <section key={scope}>
          <h2>{t(`pos.keymap.scope.${scope}`)}</h2>
          <table className="pos-table">
            <tbody>
              {runtime.keymap.list(scope).map((b) => (
                <tr key={b.actionId}>
                  <td>{t(b.labelKey)}</td>
                  <td>
                    {listeningFor === b.actionId ? (
                      <input
                        type="text"
                        readOnly
                        className="pos-capture"
                        aria-label={t("pos.keymap.remap")}
                        value="…"
                        // biome-ignore lint/a11y/noAutofocus: the capture box must receive the next keypress.
                        autoFocus
                        onKeyDown={(e) => capture(b.actionId, e)}
                      />
                    ) : (
                      <kbd>{b.binding}</kbd>
                    )}
                  </td>
                  <td>
                    <button
                      type="button"
                      className="pos-btn"
                      disabled={b.locked}
                      onClick={() => {
                        setError("");
                        setListeningFor(b.actionId);
                      }}
                    >
                      {t("pos.keymap.remap")}
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      ))}
    </div>
  );
}
