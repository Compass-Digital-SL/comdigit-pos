"use client";

import type { AcceptInvitationResponse } from "@comdigit/contracts";
import { Button, Input, Label, useToast } from "@comdigit/ui";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";

/**
 * Invite acceptance (T12): the one and only sign-up path. The invitee follows
 * the emailed `/invite?token=…` link, sets their name and password, and the API
 * creates their account and activates the membership against the single-use
 * token. No session is required — the request is unauthenticated and the token
 * is the authority — so this posts straight to the BFF-proxied accept endpoint.
 */
export function AcceptInviteForm() {
  const t = useTranslations("admin");
  const router = useRouter();
  const toast = useToast();
  const params = useSearchParams();
  const token = params.get("token") ?? "";
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [confirm, setConfirm] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    if (password !== confirm) {
      toast.toast({ variant: "danger", title: t("reset.mismatch") });
      return;
    }
    setBusy(true);
    try {
      const response = await fetch("/bff/invitations/accept", {
        method: "POST",
        headers: { "content-type": "application/json", accept: "application/json" },
        body: JSON.stringify({ token, name, password }),
        credentials: "same-origin",
      });
      if (!response.ok) {
        toast.toast({ variant: "danger", title: t("invite.error") });
        return;
      }
      (await response.json()) as AcceptInvitationResponse;
      toast.toast({ variant: "success", title: t("invite.done") });
      router.push("/signin");
    } catch {
      toast.toast({ variant: "danger", title: t("error.generic") });
    } finally {
      setBusy(false);
    }
  }

  if (!token) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">{t("invite.title")}</h2>
        <p className="text-sm text-muted-foreground">{t("invite.invalid")}</p>
        <Link href="/signin" className="text-center text-sm underline">
          {t("signin.title")}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" aria-busy={busy}>
      <h2 className="text-lg font-medium">{t("invite.title")}</h2>
      <p className="text-sm text-muted-foreground">{t("invite.subtitle")}</p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="name">{t("invite.name")}</Label>
        <Input
          id="name"
          autoComplete="name"
          required
          value={name}
          onChange={(e) => setName(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="password">{t("invite.password")}</Label>
        <Input
          id="password"
          type="password"
          autoComplete="new-password"
          minLength={10}
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="confirm">{t("invite.confirm")}</Label>
        <Input
          id="confirm"
          type="password"
          autoComplete="new-password"
          minLength={10}
          required
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
        />
      </div>
      <Button type="submit" disabled={busy}>
        {busy ? t("loading") : t("invite.submit")}
      </Button>
    </form>
  );
}
