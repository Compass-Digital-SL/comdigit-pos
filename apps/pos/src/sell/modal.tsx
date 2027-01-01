import { t } from "@comdigit/i18n";
import type { ReactNode } from "react";

/** A plain modal shell: dimmed backdrop, focus-holding panel, Escape to close. */
export function Modal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: ReactNode;
}): React.JSX.Element {
  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: modal backdrop closes on Escape.
    <div
      className="pos-overlay"
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.stopPropagation();
          onClose();
        }
      }}
    >
      <div
        className="pos-overlay__panel pos-dialog"
        role="dialog"
        aria-modal="true"
        aria-label={title}
      >
        <div className="pos-overlay__head">
          <h2>{title}</h2>
          <button
            type="button"
            className="pos-btn"
            onClick={onClose}
            aria-label={t("pos.sell.close")}
          >
            ✕
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}
