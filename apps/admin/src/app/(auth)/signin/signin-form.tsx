"use client";

import { Button, Input, Label, useToast } from "@comdigit/ui";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { type FormEvent, useState } from "react";
import { signInEmail } from "../../../lib/auth-client";

export function SignInForm() {
  const t = useTranslations("admin");
  const router = useRouter();
  const toast = useToast();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    const result = await signInEmail({ email, password });
    setBusy(false);

    if (result.ok && result.data?.twoFactorRedirect) {
      router.push("/two-factor");
      return;
    }
    if (result.ok) {
      router.push("/dashboard");
      return;
    }
    // No user enumeration: one generic message for any failed sign-in.
    toast.toast({ variant: "danger", title: t("signin.error") });
  }

  return (
    <form onSubmit={onSubmit} className="flex flex-col gap-4" aria-busy={busy}>
      <h2 className="text-lg font-medium">{t("signin.title")}</h2>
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
      <div className="flex flex-col gap-1.5">
        <Label htmlFor="password">{t("signin.password")}</Label>
        <Input
          id="password"
          type="password"
          autoComplete="current-password"
          required
          value={password}
          onChange={(e) => setPassword(e.target.value)}
        />
      </div>
      <Button type="submit" disabled={busy}>
        {busy ? t("loading") : t("signin.submit")}
      </Button>
      <Link href="/forgot-password" className="text-center text-sm text-muted-foreground underline">
        {t("signin.forgot")}
      </Link>
    </form>
  );
}
