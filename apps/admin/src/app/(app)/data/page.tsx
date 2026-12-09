import { getTranslations } from "next-intl/server";
import { ImportExport } from "./_components/import-export";

/**
 * Import / export and data migration (T16). The page is a thin server shell; the
 * wizard itself is a client component that talks to the API through the
 * same-origin BFF (`/bff/data/*`). Reachable only when the member holds
 * `data.export` (the nav gate), on the always-on `data` module.
 */
export const dynamic = "force-dynamic";

export default async function DataPage() {
  const t = await getTranslations("admin");
  return (
    <section aria-labelledby="data-heading" className="mx-auto max-w-4xl">
      <h1 id="data-heading" className="mb-1 text-2xl font-semibold">
        {t("data.title")}
      </h1>
      <p className="mb-6 text-sm text-muted-foreground">{t("data.intro")}</p>
      <ImportExport />
    </section>
  );
}
