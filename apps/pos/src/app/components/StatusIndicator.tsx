import { t } from "@comdigit/i18n";
import { useEffect, useState } from "react";
import type { SyncStatus } from "../../sync/index.js";
import { useRuntime } from "../runtime-context.js";

function formatAge(ms: number | undefined): string {
  if (ms === undefined) return "";
  const s = Math.round(ms / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m}m`;
  return `${Math.round(m / 60)}h`;
}

function label(status: SyncStatus): string {
  switch (status.phase) {
    case "revoked":
      return t("pos.status.revoked");
    case "upgrade-required":
      return t("pos.status.upgrade");
    case "syncing":
      return t("pos.status.syncing");
    default:
      break;
  }
  if (!status.online) return t("pos.status.offline");
  if (status.unsyncedCount > 0) {
    return t("pos.status.unsynced", {
      count: status.unsyncedCount,
      age: formatAge(status.unsyncedAgeMs),
    });
  }
  return t("pos.status.upToDate");
}

/** Online/offline + unsynced-count/age indicator (T21 sync client status). */
export function StatusIndicator(): React.JSX.Element {
  const runtime = useRuntime();
  const [status, setStatus] = useState<SyncStatus>(runtime.lastStatus());

  useEffect(() => runtime.subscribeStatus(setStatus), [runtime]);

  const tone = status.online ? (status.unsyncedCount > 0 ? "warn" : "ok") : "off";

  return (
    <div className="pos-status" data-tone={tone} role="status" aria-live="polite">
      <span className="pos-status__dot" aria-hidden="true" />
      <span className="pos-status__label">{label(status)}</span>
    </div>
  );
}
