import { t } from "@comdigit/i18n";
import type { KeymapScope } from "../../keymap/index.js";
import { useRuntime } from "../runtime-context.js";

/** The live `F1` keymap overlay (pos-keymap.md). Reads the registry so hints
 * stay accurate after any remap. */
export function KeymapOverlay({ onClose }: { onClose: () => void }): React.JSX.Element {
  const runtime = useRuntime();
  const scopes: KeymapScope[] = ["selling", "pay"];

  return (
    <div className="pos-overlay" role="dialog" aria-modal="true" aria-label={t("pos.keymap.title")}>
      <div className="pos-overlay__panel">
        <header className="pos-overlay__head">
          <h2>{t("pos.keymap.title")}</h2>
          <button type="button" onClick={onClose} className="pos-btn">
            {t("pos.keymap.close")} (Esc)
          </button>
        </header>
        <div className="pos-overlay__cols">
          {scopes.map((scope) => (
            <section key={scope}>
              <h3>{t(`pos.keymap.scope.${scope}`)}</h3>
              <dl className="pos-keymap__list">
                {runtime.keymap.list(scope).map((b) => (
                  <div key={b.actionId} className="pos-keymap__row">
                    <dt>
                      <kbd>{b.binding}</kbd>
                    </dt>
                    <dd>{t(b.labelKey)}</dd>
                  </div>
                ))}
              </dl>
            </section>
          ))}
        </div>
      </div>
    </div>
  );
}
