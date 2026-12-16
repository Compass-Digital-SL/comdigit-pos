"use client";

import type { EndImpersonationResponse, ImpersonationStatusResponse } from "@comdigit/contracts";
import { useApiMutation, useApiQuery, useQueryClient } from "@comdigit/sdk/react";
import { useToast } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { useEffect, useState } from "react";

/**
 * The support-impersonation banner (T12). When the current request is acting
 * under an impersonation session, every page shows a persistent, high-contrast
 * banner naming both identities and the time left — the security requirement
 * that impersonation is never silent. The status route is self-service, so the
 * banner renders whether the viewer is the platform operator or (were they to
 * load the admin) the impersonated user. The session also auto-expires server
 * side; the countdown is a courtesy, and a local tick refreshes the status as it
 * reaches zero.
 */
export function ImpersonationBanner() {
  const t = useTranslations("admin");
  const toast = useToast();
  const queryClient = useQueryClient();
  const { data } = useApiQuery<ImpersonationStatusResponse>(
    { path: "/impersonation/status" },
    { refetchInterval: 30_000 },
  );
  const end = useApiMutation<EndImpersonationResponse>({
    method: "POST",
    path: "/impersonation/sessions/end",
  });

  const expiresAt = data?.active ? data.expiresAt : null;
  const remaining = useCountdown(expiresAt);

  // When the countdown runs out, re-read the status so the banner clears.
  useEffect(() => {
    if (expiresAt && remaining === "0:00") {
      queryClient.invalidateQueries({ queryKey: ["/impersonation/status", {}, {}] });
    }
  }, [expiresAt, remaining, queryClient]);

  if (!data?.active) return null;

  return (
    <div
      role="alert"
      className="flex flex-wrap items-center justify-between gap-2 bg-danger px-4 py-2 text-sm font-medium text-danger-foreground"
    >
      <span>
        {t("impersonation.banner", {
          operator: data.impersonatorUserId ?? "—",
          target: data.targetUserId ?? "—",
        })}
        {remaining ? ` · ${t("impersonation.remaining", { time: remaining })}` : ""}
      </span>
      <button
        type="button"
        disabled={end.isPending}
        onClick={() =>
          end.mutate(
            {},
            {
              onError: () => toast.toast({ variant: "danger", title: t("error.generic") }),
              onSettled: () =>
                queryClient.invalidateQueries({
                  queryKey: ["/impersonation/status", {}, {}],
                }),
            },
          )
        }
        className="rounded-md bg-danger-foreground/15 px-3 py-1 font-semibold underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-danger-foreground"
      >
        {t("impersonation.end")}
      </button>
    </div>
  );
}

/** A `m:ss` countdown to an ISO instant, or null when there is no target. */
function useCountdown(iso: string | null): string | null {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (!iso) return;
    const id = setInterval(() => setNow(Date.now()), 1_000);
    return () => clearInterval(id);
  }, [iso]);
  if (!iso) return null;
  const ms = Math.max(0, new Date(iso).getTime() - now);
  const total = Math.floor(ms / 1000);
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${seconds.toString().padStart(2, "0")}`;
}
