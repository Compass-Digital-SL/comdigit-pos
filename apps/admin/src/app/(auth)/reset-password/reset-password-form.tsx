"use client";

import { Button, Input, Label, useToast } from "@comdigit/ui";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { resetPassword } from "../../../lib/auth-client";

export function ResetPasswordForm() {
  const t = useTranslations("admin");
  const router = useRouter();
  const toast = useToast();
  const params = useSearchParams();
  const token = params.get("token") ?? "";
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
    const result = await resetPassword({ token, newPassword: password });
    setBusy(false);
    if (result.ok) {
      toast.toast({ variant: "success", title: t("reset.done") });
      router.push("/signin");
      return;
    }
    toast.toast({ variant: "danger", title: t("error.generic") });
  }

  if (!token) {
    return (
      <div className="flex flex-col gap-4">
        <h2 className="text-lg font-medium">{t("reset.title")}</h2>
        <p className="text-sm text-muted-foreground">{t("reset.invalid")}</p>
        <Link href="/forgot-password" className="text-center text-sm underline">
          {t("forgot.title")}
        </Link>
      </div>
    );
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" aria-busy={busy}>
      <h2 className="text-lg font-medium">{t("reset.title")}</h2>
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="password">{t("reset.password")}</Label>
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
        <Label htmlFor="confirm">{t("reset.confirm")}</Label>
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
        {busy ? t("loading") : t("reset.submit")}
      </Button>
    </form>
  );
}
