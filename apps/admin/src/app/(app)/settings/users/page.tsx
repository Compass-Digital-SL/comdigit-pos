import { requirePermission } from "../../../../lib/guard";
import { UsersClient } from "./users-client";

export const dynamic = "force-dynamic";

/** Users administration (T12). Gated by `users.manage`; data is loaded client-side. */
export default async function UsersPage() {
  await requirePermission("users.manage");
  return <UsersClient />;
}
