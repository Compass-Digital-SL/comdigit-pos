"use client";

import {
  type ConsentStatusResponse,
  type ConsentSummary,
  type GrantConsentBody,
  MAX_CONSENT_MINUTES,
} from "@comdigit/contracts";
import { ApiError } from "@comdigit/sdk";
import { useApiMutation, useApiQuery, useQueryClient } from "@comdigit/sdk/react";
import { Button, Input, useToast } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { useState } from "react";
import { Field } from "../users/users-client";

const CONSENT_KEY = ["/impersonation/consent", {}, {}] as const;

/**
 * Support access (T12): a tenant owner/admin grants Compass support staff
 * time-boxed, audited consent to act in the account (≤ 4 h), and can revoke it
 * at any time. There is no "impersonate" button here — starting a session is a
 * platform-only action (the fleet console, T39); this screen is the tenant's
 * side of the handshake. While a grant is active, the global banner shows on
 * every page once a session is running.
 */
export function SupportAccessClient() {
  const t = useTranslations("admin");
  const status = useApiQuery<ConsentStatusResponse>({ path: "/impersonation/consent" });
  const grant = status.data?.grant;
  const active = grant?.active ?? false;

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold">{t("support.title")}</h1>
        <p className="mt-1 text-sm text-muted-foreground">{t("support.intro")}</p>
      </div>

      {status.isLoading ? (
        <p className="text-muted-foreground">{t("loading")}</p>
      ) : active && grant ? (
        <ActiveGrant grant={grant} />
      ) : (
        <GrantForm />
      )}
    </div>
  );
}

function ActiveGrant({ grant }: { grant: ConsentSummary }) {
  const t = useTranslations("admin");
  const toast = useToast();
  const queryClient = useQueryClient();
  const revoke = useApiMutation<ConsentStatusResponse, Record<string, never>>(
    { method: "POST", path: "/impersonation/consent/revoke" },
    {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: CONSENT_KEY });
        toast.toast({ variant: "success", title: t("support.revoked") });
      },
      onError: (e) => toast.toast({ variant: "danger", title: errorText(e, t) }),
    },
  );

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-success/40 bg-success/10 p-4">
      <p className="font-medium">{t("support.active")}</p>
      <dl className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-sm">
        <dt className="text-muted-foreground">{t("support.expires")}</dt>
        <dd>{new Date(grant.expiresAt).toLocaleString()}</dd>
        {grant.reason && (
          <>
            <dt className="text-muted-foreground">{t("support.reason")}</dt>
            <dd>{grant.reason}</dd>
          </>
        )}
      </dl>
      <div>
        <Button variant="danger" disabled={revoke.isPending} onClick={() => revoke.mutate({})}>
          {revoke.isPending ? t("loading") : t("support.revoke")}
        </Button>
      </div>
    </div>
  );
}

function GrantForm() {
  const t = useTranslations("admin");
  const toast = useToast();
  const queryClient = useQueryClient();
  const [minutes, setMinutes] = useState(60);
  const [reason, setReason] = useState("");

  const grant = useApiMutation<ConsentSummary, { body: GrantConsentBody }>(
    { method: "POST", path: "/impersonation/consent" },
    {
      onSuccess: () => {
        queryClient.invalidateQueries({ queryKey: CONSENT_KEY });
        toast.toast({ variant: "success", title: t("support.granted") });
        setReason("");
      },
      onError: (e) => toast.toast({ variant: "danger", title: errorText(e, t) }),
    },
  );

  function submit(event: React.FormEvent) {
    event.preventDefault();
    grant.mutate({
      body: { durationMinutes: minutes, ...(reason ? { reason } : {}) },
    });
  }

  return (
    <form
      onSubmit={submit}
      className="flex flex-col gap-4 rounded-lg border border-border bg-card p-4"
      aria-busy={grant.isPending}
    >
      <Field
        label={t("support.duration")}
        hint={t("support.durationHint", { max: MAX_CONSENT_MINUTES })}
      >
        <Input
          type="number"
          min={1}
          max={MAX_CONSENT_MINUTES}
          required
          value={minutes}
          onChange={(e) => setMinutes(clampMinutes(e.target.value))}
        />
      </Field>
      <Field label={t("support.reasonLabel")} hint={t("support.reasonHint")}>
        <Input value={reason} onChange={(e) => setReason(e.target.value)} maxLength={500} />
      </Field>
      <div>
        <Button type="submit" disabled={grant.isPending}>
          {grant.isPending ? t("loading") : t("support.grant")}
        </Button>
      </div>
    </form>
  );
}

function clampMinutes(raw: string): number {
  const n = Number.parseInt(raw, 10);
  if (Number.isNaN(n)) return 1;
  return Math.min(MAX_CONSENT_MINUTES, Math.max(1, n));
}

function errorText(error: unknown, t: (key: string) => string): string {
  if (error instanceof ApiError && typeof error.message === "string" && error.message) {
    return error.message;
  }
  return t("error.generic");
}
