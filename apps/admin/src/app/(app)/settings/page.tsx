import Link from "next/link";
import { redirect } from "next/navigation";
import { getTranslations } from "next-intl/server";
import { getCapabilities, UnauthenticatedError } from "../../../lib/api";
import { buildSettingsSections } from "../../../lib/nav";

export const dynamic = "force-dynamic";

/**
 * The Settings hub (T12). The administration tools — users, roles, the audit
 * log and support access — live under here rather than in the primary nav; each
 * card appears only when the member holds the permission its pages require
 * (CLAUDE.md §3: UI navigation is permission-gated). Each card is also a
 * `Ctrl+K` command, registered by the shell.
 */
export default async function SettingsPage() {
  let caps: Awaited<ReturnType<typeof getCapabilities>>;
  try {
    caps = await getCapabilities();
  } catch (error) {
    if (error instanceof UnauthenticatedError) redirect("/signin");
    throw error;
  }

  const t = await getTranslations("admin");
  const sections = buildSettingsSections(caps, (key) => t(key.replace(/^admin\./, "")));

  return (
    <section aria-labelledby="settings-heading" className="mx-auto max-w-4xl">
      <h1 id="settings-heading" className="mb-4 text-2xl font-semibold">
        {t("nav.settings")}
      </h1>
      {sections.length === 0 ? (
        <p className="text-muted-foreground">{t("placeholder.soon")}</p>
      ) : (
        <ul className="grid gap-3 tablet:grid-cols-2">
          {sections.map((section) => (
            <li key={section.id}>
              <Link
                href={section.href}
                className="flex flex-col gap-1 rounded-lg border border-border bg-card p-4 hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
              >
                <span className="font-medium">{section.label}</span>
                <span className="text-sm text-muted-foreground">
                  {t(`${section.id === "support-access" ? "support" : section.id}.subtitle`)}
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
