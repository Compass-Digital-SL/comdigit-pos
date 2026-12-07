import { getTranslations } from "next-intl/server";

export const dynamic = "force-dynamic";

/** The empty dashboard. Widgets arrive with their feature tasks (owner
 * dashboard is T36); for now it confirms the shell renders and routes. */
export default async function DashboardPage() {
  const t = await getTranslations("admin");
  return (
    <section aria-labelledby="dashboard-heading" className="mx-auto max-w-4xl">
      <h1 id="dashboard-heading" className="mb-4 text-2xl font-semibold">
        {t("nav.dashboard")}
      </h1>
      <div className="rounded-lg border border-dashed border-border p-10 text-center text-muted-foreground">
        {t("dashboard.empty")}
      </div>
    </section>
  );
}
