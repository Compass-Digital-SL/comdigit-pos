"use client";

import { Button, Input, Label, useToast } from "@comdigit/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { verifyTotp } from "../../../lib/auth-client";

export function TwoFactorForm() {
  const t = useTranslations("admin");
  const router = useRouter();
  const toast = useToast();
  const [code, setCode] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const result = await verifyTotp({ code });
    setBusy(false);
    if (result.ok) {
      router.push("/dashboard");
      return;
    }
    toast.toast({ variant: "danger", title: t("twofa.error") });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" aria-busy={busy}>
      <h2 className="text-lg font-medium">{t("twofa.title")}</h2>
      <p className="text-sm text-muted-foreground">{t("twofa.hint")}</p>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="code">{t("signin.twofa")}</Label>
        <Input
          id="code"
          inputMode="numeric"
          autoComplete="one-time-code"
          pattern="[0-9]*"
          required
          value={code}
          onChange={(e) => setCode(e.target.value)}
        />
      </div>
      <Button type="submit" disabled={busy}>
        {busy ? t("loading") : t("twofa.submit")}
      </Button>
    </form>
  );
}
