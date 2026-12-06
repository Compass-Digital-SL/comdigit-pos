import { getTranslations } from "next-intl/server";

/**
 * A stub page for a navigable section whose feature screens land in a later
 * task (T11b delivers the shell, not the feature pages). The nav only links
 * here for modules the member can access, so these are reachable by design.
 */
export async function Placeholder({ titleKey }: { titleKey: string }) {
  const t = await getTranslations("admin");
  return (
    <section aria-labelledby="section-heading" className="mx-auto max-w-4xl">
      <h1 id="section-heading" className="mb-4 text-2xl font-semibold">
        {t(titleKey)}
      </h1>
      <p className="text-muted-foreground">{t("placeholder.soon")}</p>
    </section>
  );
}
