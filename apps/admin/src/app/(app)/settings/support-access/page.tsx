import { requirePermission } from "../../../../lib/guard";
import { SupportAccessClient } from "./support-access-client";

export const dynamic = "force-dynamic";

/** Support-access consent (T12). Gated by `users.manage`; data is loaded client-side. */
export default async function SupportAccessPage() {
  await requirePermission("users.manage");
  return <SupportAccessClient />;
}
