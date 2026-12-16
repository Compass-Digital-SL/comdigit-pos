import { requirePermission } from "../../../../lib/guard";
import { RolesClient } from "./roles-client";

export const dynamic = "force-dynamic";

/** Role administration (T12). Gated by `roles.manage`; data is loaded client-side. */
export default async function RolesPage() {
  await requirePermission("roles.manage");
  return <RolesClient />;
}
