"use client";

import type { ImportEntity, ImportJob, RowError } from "@comdigit/contracts";
import { Button, Input, Label, useToast } from "@comdigit/ui";
import { useTranslations } from "next-intl";
import { type ChangeEvent, useCallback, useEffect, useMemo, useRef, useState } from "react";

/**
 * The import/export wizard (T16). Talks to the API through the same-origin BFF.
 * One screen with an Import and an Export mode; the import flow is: pick an
 * entity → (optionally) download the template → map columns → upload for a dry
 * run → review the row-level report → commit the good rows with live progress.
 * Laid out to work at 360 px (stacked) and on desktop.
 */

type Mode = "import" | "export";
type Format = "csv" | "xlsx";

async function bff<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`/bff${path}`, {
    ...init,
    headers: {
      accept: "application/json",
      ...(init?.body ? { "content-type": "application/json" } : {}),
      ...init?.headers,
    },
  });
  if (!res.ok) throw new Error(`${path} failed (${res.status})`);
  return (await res.json()) as T;
}

/** base64-encode bytes in chunks (avoids call-stack limits on large files). */
function toBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function downloadFile(filename: string, contentType: string, contentBase64: string): void {
  const binary = atob(contentBase64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  const url = URL.createObjectURL(new Blob([bytes], { type: contentType }));
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  a.click();
  URL.revokeObjectURL(url);
}

export function ImportExport() {
  const t = useTranslations("admin");
  const toast = useToast();
  const [mode, setMode] = useState<Mode>("import");
  const [entities, setEntities] = useState<ImportEntity[]>([]);

  useEffect(() => {
    bff<{ entities: ImportEntity[] }>("/data/entities")
      .then((r) => setEntities(r.entities))
      .catch(() => toast.toast({ variant: "danger", title: t("error.generic") }));
  }, [t, toast]);

  return (
    <div>
      <div role="tablist" aria-label={t("data.title")} className="mb-6 flex gap-2 border-b">
        <TabButton active={mode === "import"} onClick={() => setMode("import")}>
          {t("data.import.tab")}
        </TabButton>
        <TabButton active={mode === "export"} onClick={() => setMode("export")}>
          {t("data.export.tab")}
        </TabButton>
      </div>
      {mode === "import" ? (
        <ImportPanel entities={entities} />
      ) : (
        <ExportPanel entities={entities} />
      )}
    </div>
  );
}

function TabButton({
  active,
  onClick,
  children,
}: {
  active: boolean;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="tab"
      aria-selected={active}
      onClick={onClick}
      className={`-mb-px border-b-2 px-4 py-2 text-sm font-medium ${
        active ? "border-primary text-foreground" : "border-transparent text-muted-foreground"
      }`}
    >
      {children}
    </button>
  );
}

function EntitySelect({
  entities,
  value,
  onChange,
  label,
}: {
  entities: ImportEntity[];
  value: string;
  onChange: (id: string) => void;
  label: string;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="entity">{label}</Label>
      <select
        id="entity"
        value={value}
        onChange={(e) => onChange(e.target.value)}
        className="h-11 rounded-md border border-input bg-background px-3 text-sm"
      >
        {entities.map((e) => (
          <option key={e.id} value={e.id}>
            {e.label}
          </option>
        ))}
      </select>
    </div>
  );
}

function FormatSelect({
  value,
  onChange,
  label,
}: {
  value: Format;
  onChange: (f: Format) => void;
  label: string;
}) {
  return (
    <div className="grid gap-1.5">
      <Label htmlFor="format">{label}</Label>
      <select
        id="format"
        value={value}
        onChange={(e) => onChange(e.target.value as Format)}
        className="h-11 rounded-md border border-input bg-background px-3 text-sm"
      >
        <option value="csv">CSV</option>
        <option value="xlsx">Excel (XLSX)</option>
      </select>
    </div>
  );
}

function ImportPanel({ entities }: { entities: ImportEntity[] }) {
  const t = useTranslations("admin");
  const toast = useToast();
  const [entityId, setEntityId] = useState("");
  const [format, setFormat] = useState<Format>("csv");
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const [job, setJob] = useState<ImportJob | null>(null);
  const [busy, setBusy] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  const entity = useMemo(() => entities.find((e) => e.id === entityId), [entities, entityId]);

  useEffect(() => {
    if (entities.length > 0 && entityId === "") setEntityId(entities[0]?.id ?? "");
  }, [entities, entityId]);

  // Default the mapping to the template (each field reads its own label column).
  useEffect(() => {
    if (!entity) return;
    setMapping(Object.fromEntries(entity.columns.map((c) => [c.key, c.label])));
    setJob(null);
  }, [entity]);

  const downloadTemplate = useCallback(async () => {
    if (!entity) return;
    const file = await bff<{ filename: string; contentType: string; contentBase64: string }>(
      `/data/template?entity=${entity.id}&format=${format}`,
    );
    downloadFile(file.filename, file.contentType, file.contentBase64);
  }, [entity, format]);

  const onFile = useCallback(
    async (ev: ChangeEvent<HTMLInputElement>) => {
      const file = ev.target.files?.[0];
      if (!file || !entity) return;
      setBusy(true);
      try {
        const bytes = new Uint8Array(await file.arrayBuffer());
        const fmt: Format = file.name.toLowerCase().endsWith(".xlsx") ? "xlsx" : "csv";
        setFormat(fmt);
        const result = await bff<{ job: ImportJob }>("/data/imports", {
          method: "POST",
          body: JSON.stringify({
            entity: entity.id,
            format: fmt,
            filename: file.name,
            mapping: { entity: entity.id, columns: mapping },
            contentBase64: toBase64(bytes),
          }),
        });
        setJob(result.job);
      } catch {
        toast.toast({ variant: "danger", title: t("error.generic") });
      } finally {
        setBusy(false);
        if (fileRef.current) fileRef.current.value = "";
      }
    },
    [entity, mapping, t, toast],
  );

  const commit = useCallback(async () => {
    if (!job) return;
    setBusy(true);
    try {
      const { job: started } = await bff<{ job: ImportJob }>(`/data/imports/${job.id}/commit`, {
        method: "POST",
      });
      setJob(started);
      // Poll until the background commit finishes.
      for (;;) {
        await new Promise((r) => setTimeout(r, 400));
        const { job: polled } = await bff<{ job: ImportJob }>(`/data/imports/${job.id}`);
        setJob(polled);
        if (polled.status === "committed" || polled.status === "failed") {
          toast.toast({
            variant: polled.status === "committed" ? "success" : "danger",
            title: t(polled.status === "committed" ? "data.committed" : "data.failed"),
          });
          break;
        }
      }
    } catch {
      toast.toast({ variant: "danger", title: t("error.generic") });
    } finally {
      setBusy(false);
    }
  }, [job, t, toast]);

  const committing = job?.status === "committing";
  const canCommit = job?.status === "validated" && job.okRows > 0 && !busy;

  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <EntitySelect
          entities={entities}
          value={entityId}
          onChange={setEntityId}
          label={t("data.entity")}
        />
        <FormatSelect value={format} onChange={setFormat} label={t("data.format")} />
      </div>

      <div>
        <Button type="button" variant="outline" onClick={downloadTemplate} disabled={!entity}>
          {t("data.template")}
        </Button>
      </div>

      {entity ? (
        <fieldset className="grid gap-3 rounded-md border p-4">
          <legend className="px-1 text-sm font-medium">{t("data.mapping.title")}</legend>
          <p className="text-xs text-muted-foreground">{t("data.mapping.hint")}</p>
          <div className="grid gap-3 sm:grid-cols-2">
            {entity.columns.map((c) => (
              <div key={c.key} className="grid gap-1.5">
                <Label htmlFor={`map-${c.key}`}>
                  {c.label}
                  {c.required ? <span className="ml-1 text-danger">*</span> : null}
                </Label>
                <Input
                  id={`map-${c.key}`}
                  value={mapping[c.key] ?? ""}
                  onChange={(e) => setMapping((m) => ({ ...m, [c.key]: e.target.value }))}
                />
              </div>
            ))}
          </div>
        </fieldset>
      ) : null}

      <div className="grid gap-2">
        <Label htmlFor="file">{t("data.file")}</Label>
        <input
          ref={fileRef}
          id="file"
          type="file"
          accept=".csv,.xlsx,text/csv"
          onChange={onFile}
          disabled={busy || !entity}
          className="text-sm"
        />
        <p className="text-xs text-muted-foreground">{t("data.dryRun.note")}</p>
      </div>

      {job ? <Report job={job} /> : null}

      {job && job.status !== "committed" ? (
        <div className="flex items-center gap-3">
          <Button type="button" onClick={commit} disabled={!canCommit}>
            {committing ? t("data.committing") : t("data.commit")}
          </Button>
          {committing ? (
            <span className="text-sm text-muted-foreground" aria-live="polite">
              {t("data.progress", { processed: job.processedRows, total: job.totalRows })}
            </span>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function Stat({ label, value, tone }: { label: string; value: number; tone?: "ok" | "error" }) {
  return (
    <div className="rounded-md border p-3">
      <div
        className={`text-2xl font-semibold ${
          tone === "error" && value > 0 ? "text-danger" : tone === "ok" ? "text-foreground" : ""
        }`}
      >
        {value}
      </div>
      <div className="text-xs text-muted-foreground">{label}</div>
    </div>
  );
}

function Report({ job }: { job: ImportJob }) {
  const t = useTranslations("admin");
  return (
    <div className="grid gap-4">
      {job.message ? <p className="text-sm text-warning">{job.message}</p> : null}
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        <Stat label={t("data.report.total")} value={job.totalRows} />
        <Stat label={t("data.report.ok")} value={job.okRows} tone="ok" />
        <Stat label={t("data.report.error")} value={job.errorRows} tone="error" />
        <Stat label={t("data.report.duplicate")} value={job.duplicateRows} />
      </div>
      <ErrorTable errors={job.errors} />
    </div>
  );
}

function ErrorTable({ errors }: { errors: RowError[] }) {
  const t = useTranslations("admin");
  if (errors.length === 0)
    return <p className="text-sm text-muted-foreground">{t("data.errors.none")}</p>;
  return (
    <div className="overflow-x-auto">
      <h3 className="mb-2 text-sm font-medium">{t("data.errors.title")}</h3>
      <table className="w-full border-collapse text-sm">
        <thead>
          <tr className="border-b text-left text-muted-foreground">
            <th className="py-1 pr-4">{t("data.errors.row")}</th>
            <th className="py-1 pr-4">{t("data.errors.column")}</th>
            <th className="py-1">{t("data.errors.reason")}</th>
          </tr>
        </thead>
        <tbody>
          {errors.slice(0, 200).map((e) => (
            <tr key={`${e.row}-${e.column ?? ""}-${e.reason}`} className="border-b">
              <td className="py-1 pr-4 tabular-nums">{e.row}</td>
              <td className="py-1 pr-4">{e.column ?? ""}</td>
              <td className="py-1">{e.reason}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function ExportPanel({ entities }: { entities: ImportEntity[] }) {
  const t = useTranslations("admin");
  const toast = useToast();
  const [entityId, setEntityId] = useState("");
  const [format, setFormat] = useState<Format>("csv");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (entities.length > 0 && entityId === "") setEntityId(entities[0]?.id ?? "");
  }, [entities, entityId]);

  const run = useCallback(async () => {
    if (!entityId) return;
    setBusy(true);
    try {
      const file = await bff<{ filename: string; contentType: string; contentBase64: string }>(
        `/data/export?entity=${entityId}&format=${format}`,
      );
      downloadFile(file.filename, file.contentType, file.contentBase64);
    } catch {
      toast.toast({ variant: "danger", title: t("error.generic") });
    } finally {
      setBusy(false);
    }
  }, [entityId, format, t, toast]);

  return (
    <div className="grid gap-6">
      <div className="grid gap-4 sm:grid-cols-2">
        <EntitySelect
          entities={entities}
          value={entityId}
          onChange={setEntityId}
          label={t("data.export.entity")}
        />
        <FormatSelect value={format} onChange={setFormat} label={t("data.format")} />
      </div>
      <p className="text-xs text-muted-foreground">{t("data.export.note")}</p>
      <div>
        <Button type="button" onClick={run} disabled={busy || !entityId}>
          {t("data.export.run")}
        </Button>
      </div>
    </div>
  );
}
