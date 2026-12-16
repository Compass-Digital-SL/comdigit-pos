import { requirePermission } from "../../../../lib/guard";
import { AuditClient } from "./audit-client";

export const dynamic = "force-dynamic";

/** Audit log viewer (T12). Gated by `audit.read`; data is loaded client-side. */
export default async function AuditPage() {
  await requirePermission("audit.read");
  return <AuditClient />;
}
