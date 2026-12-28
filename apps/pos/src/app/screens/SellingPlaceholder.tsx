import { t } from "@comdigit/i18n";

/**
 * Placeholder for the selling screen (built in T22). The shell owns the frame,
 * status, lock and keymap; this is where the cart/scan UI will mount.
 */
export function SellingPlaceholder(): React.JSX.Element {
  return (
    <div className="pos-selling">
      <p className="pos-muted">{t("pos.shell.title")}</p>
      <p className="pos-muted">
        <kbd>{"F1"}</kbd> · {t("pos.action.help")}
      </p>
    </div>
  );
}
