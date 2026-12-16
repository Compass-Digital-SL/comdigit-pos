import { Suspense } from "react";
import { AcceptInviteForm } from "./accept-invite-form";

export const dynamic = "force-dynamic";

export default function InvitePage() {
  return (
    <Suspense fallback={null}>
      <AcceptInviteForm />
    </Suspense>
  );
}
