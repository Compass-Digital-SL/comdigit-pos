"use client";

import { Button, Input, Label } from "@comdigit/ui";
import Link from "next/link";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { requestPasswordReset } from "../../../lib/auth-client";

export function ForgotPasswordForm() {
  const t = useTranslations("admin");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    await requestPasswordReset({
      email,
      redirectTo: `${window.location.origin}/reset-password`,
    });
    setBusy(false);
    // Always confirm, whether or not the address exists (no user enumeration).
    setSent(true);
  }

  if (sent) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">{t("forgot.title")}</h2>
        <p className="text-sm text-muted-foreground">{t("forgot.sent")}</p>
        <Link href="/signin" className="text-center text-sm underline">
          {t("signin.title")}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" aria-busy={busy}>
      <h2 className="text-lg font-medium">{t("forgot.title")}</h2>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="email">{t("signin.email")}</Label>
        <Input
          id="email"
          type="email"
          autoComplete="username"
          required
          value={email}
          onChange={(e) => setEmail(e.target.value)}
        />
      </div>
      <Button type="submit" disabled={busy}>
        {busy ? t("loading") : t("forgot.submit")}
      </Button>
      <Link href="/signin" className="text-center text-sm text-muted-foreground underline">
        {t("signin.title")}
      </Link>
    </form>
  );
}
