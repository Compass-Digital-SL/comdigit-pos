import type {
  ColumnMapping,
  CreateImportJob,
  CreateImportMapping,
  FileDownloadResponse,
  ImportEntity,
  ImportFormat,
  ImportJob,
  ImportMapping,
} from "@comdigit/contracts";
import {
  ERROR_SAMPLE_CAP,
  type Grid,
  type ImportReport,
  type RowError,
  templateExampleRow,
  templateHeader,
  validateGrid,
} from "@comdigit/core";
import type { TenantDatabase, TenantGucs, TenantTx } from "../../db.js";
import { BadRequestError, ConflictError, NotFoundError } from "../../errors.js";
import { assertDefaultPricesAllowed } from "../../location-scope.js";
import type { RouteContext } from "../../registry/define-route.js";
import { record } from "../audit/index.js";
import { ADAPTERS, entityAdapter, type RecordRow } from "./adapters.js";
import { contentTypeFor, decodeToGrid, encodeFromGrid, extensionFor } from "./codec.js";
import { ENTITY_ORDER, entitySpec, toEntityDto } from "./entities.js";

/**
 * Import/export service (T16). An import is a background job: the upload route
 * decodes the file, runs the pure dry run (validation report, no DB changes) and
 * stores the job + raw bytes; the commit route claims the job and a background
 * task re-reads the bytes and upserts the good rows in batched transactions,
 * persisting progress after each batch so the wizard can poll. Export and the
 * downloadable templates are synchronous.
 */

const CHUNK = 1000;

// --- row mapping -----------------------------------------------------------

interface JobRow {
  id: string;
  entity: string;
  format: ImportFormat;
  filename: string | null;
  status: ImportJob["status"];
  dry_run: boolean;
  total_rows: number;
  processed_rows: number;
  ok_rows: number;
  error_rows: number;
  duplicate_rows: number;
  errors: RowError[];
  message: string | null;
  created_at: Date;
  started_at: Date | null;
  finished_at: Date | null;
}

const iso = (d: Date | null): string | null => (d ? new Date(d).toISOString() : null);

function toJob(r: JobRow): ImportJob {
  return {
    id: r.id,
    entity: r.entity as ImportJob["entity"],
    format: r.format,
    filename: r.filename,
    status: r.status,
    dryRun: r.dry_run,
    totalRows: r.total_rows,
    processedRows: r.processed_rows,
    okRows: r.ok_rows,
    errorRows: r.error_rows,
    duplicateRows: r.duplicate_rows,
    errors: Array.isArray(r.errors) ? r.errors : [],
    message: r.message,
    createdAt: new Date(r.created_at).toISOString(),
    startedAt: iso(r.started_at),
    finishedAt: iso(r.finished_at),
  };
}

const JOB_COLS = `id, entity, format, filename, status, dry_run, total_rows, processed_rows,
  ok_rows, error_rows, duplicate_rows, errors, message, created_at, started_at, finished_at`;

async function loadJob(tx: TenantTx, id: string): Promise<JobRow | undefined> {
  const rows =
    (await tx`select ${tx.unsafe(JOB_COLS)} from import_jobs where id = ${id}`) as unknown as JobRow[];
  return rows[0];
}

// --- entities --------------------------------------------------------------

export function listEntities(): ImportEntity[] {
  return ENTITY_ORDER.map((id) => toEntityDto(requireSpec(id)));
}

function requireSpec(entity: string) {
  const spec = entitySpec(entity);
  if (!spec) throw new BadRequestError(`unknown import entity "${entity}"`);
  return spec;
}

// --- dry run (upload) ------------------------------------------------------

export async function createImportJob(
  ctx: RouteContext,
  body: CreateImportJob,
): Promise<ImportJob> {
  const spec = requireSpec(body.entity);
  const bytes = decodeBase64(body.contentBase64);
  const grid = decodeToGrid(bytes, body.format);

  const { report, resolved } = validateGrid(grid, body.mapping as ColumnMapping, spec);
  // A mapped column whose header is not in the file is simply not read (an
  // optional field stays blank; a required one is reported per row by the dry
  // run). It is surfaced as an informational note, not a fatal job failure.
  const message =
    resolved.missingHeaders.length > 0
      ? `Mapped columns not found in the file (ignored): ${resolved.missingHeaders.join(", ")}.`
      : null;

  const status = "validated";
  const rows = (await ctx.tx`
    insert into import_jobs (
      tenant_id, entity, format, filename, status, dry_run, mapping, source_bytes,
      total_rows, ok_rows, error_rows, duplicate_rows, errors, message, created_by, finished_at
    ) values (
      nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${body.entity}, ${body.format}, ${body.filename ?? null}, ${status}, true,
      ${ctx.tx.json(body.mapping as never)}, ${toBuffer(bytes)},
      ${report.totalRows}, ${report.okRows}, ${report.errorRows}, ${report.duplicateRows},
      ${ctx.tx.json(sampleErrors(report) as never)}, ${message}, ${ctx.userId ?? null}, now()
    )
    returning ${ctx.tx.unsafe(JOB_COLS)}
  `) as unknown as JobRow[];
  return toJob(rows[0] as JobRow);
}

function sampleErrors(report: ImportReport): RowError[] {
  return report.errors.slice(0, ERROR_SAMPLE_CAP);
}

// --- commit ----------------------------------------------------------------

/**
 * Validate that a job can be committed and return it. The state transition
 * (validated → committing) happens atomically inside {@link runCommit}, in its
 * own transaction, so it is never lost against this request's transaction and a
 * double commit cannot slip through.
 */
export async function startCommit(ctx: RouteContext, id: string): Promise<ImportJob> {
  const job = await loadJob(ctx.tx, id);
  if (!job) throw new NotFoundError(`import job ${id} not found`);
  // Imported prices are the default ones, which every location uses.
  if (job.entity === "prices") await assertDefaultPricesAllowed(ctx);
  if (job.status === "committed") throw new ConflictError("this import has already been committed");
  if (job.status === "committing") throw new ConflictError("this import is already committing");
  if (job.status !== "validated") {
    throw new ConflictError(`cannot commit a job in status "${job.status}"`);
  }
  return toJob(job);
}

/**
 * Run a claimed import to completion as a background task: re-read the source
 * bytes, validate, then upsert the good rows in batched transactions, persisting
 * progress after each batch. Exported so the integration test can await it;
 * the route kicks it off and returns immediately.
 */
export async function runCommit(db: TenantDatabase, gucs: TenantGucs, id: string): Promise<void> {
  const loaded = await db.runInTenantTx(gucs, async (tx) => {
    // Atomic claim: only a validated job can be moved to committing, and only
    // once (guards against a double commit). No row ⇒ already handled.
    const claimed = (await tx`
      update import_jobs set status = 'committing', dry_run = false, started_at = now(),
        processed_rows = 0, ok_rows = 0, error_rows = 0, errors = '[]'::jsonb
      where id = ${id} and status = 'validated'
      returning ${tx.unsafe(JOB_COLS)}, mapping, source_bytes
    `) as unknown as (JobRow & { mapping: ColumnMapping; source_bytes: Buffer | null })[];
    const row = claimed[0];
    if (!row) return undefined;
    return { job: row, mapping: row.mapping, bytes: row.source_bytes ?? null };
  });
  if (!loaded) return; // not claimed / already handled
  if (!loaded.bytes || !loaded.mapping) {
    await failJob(db, gucs, id, "the uploaded file is no longer available");
    return;
  }
  const mapping = loaded.mapping;

  const spec = entitySpec(loaded.job.entity);
  const adapter = entityAdapter(loaded.job.entity);
  if (!spec || !adapter) {
    await failJob(db, gucs, id, `unknown import entity "${loaded.job.entity}"`);
    return;
  }

  try {
    const grid = decodeToGrid(new Uint8Array(loaded.bytes), loaded.job.format);
    const { report, ordered } = validateGrid(grid, mapping, spec, { collect: true });
    const good = (ordered ?? []) as RecordRow[];

    // Build reference lookups once (own tx), reused across chunk transactions.
    const adapterCtx = await db.runInTenantTx(gucs, (tx) => adapter.prepare(tx, gucs.tenantId));

    const errorSample: RowError[] = [...sampleErrors(report)];
    const commitErrorRows = new Set<number>();
    let okRows = 0;
    let processed = report.errorRows; // dry-run bad rows count as already processed

    const addErrors = (errs: RowError[]) => {
      for (const e of errs) {
        commitErrorRows.add(e.row);
        if (errorSample.length < ERROR_SAMPLE_CAP) errorSample.push(e);
      }
    };

    for (let i = 0; i < good.length; i += CHUNK) {
      const chunk = good.slice(i, i + CHUNK);
      const result = await db.runInTenantTx(gucs, (tx) =>
        adapter.commitChunk(tx, gucs.tenantId, adapterCtx, chunk),
      );
      okRows += result.ok;
      processed += chunk.length;
      addErrors(result.errors);
      await updateProgress(db, gucs, id, processed, okRows, errorSample);
    }

    if (adapter.finalize) {
      const finalize = adapter.finalize;
      const finErrors = await db.runInTenantTx(gucs, (tx) =>
        finalize(tx, gucs.tenantId, adapterCtx, good),
      );
      addErrors(finErrors);
    }

    const errorRows = report.errorRows + commitErrorRows.size;
    // The authoritative committed count: every good (deduped) row minus those
    // that failed at commit time. This also corrects an adapter like categories
    // that counts a chunk row as ok before finalize rejects its parent — a row
    // rejected at commit is never counted as both ok and error.
    const committedOk = Math.max(0, good.length - commitErrorRows.size);
    await db.runInTenantTx(gucs, async (tx) => {
      await tx`
        update import_jobs set
          status = 'committed', dry_run = false, finished_at = now(),
          total_rows = ${report.totalRows},
          processed_rows = ${report.totalRows},
          ok_rows = ${committedOk},
          error_rows = ${errorRows},
          duplicate_rows = ${report.duplicateRows},
          errors = ${tx.json(errorSample as never)},
          source_bytes = null
        where id = ${id}
      `;
      await record(tx, gucs.tenantId, {
        action: "data.import",
        entityType: loaded.job.entity,
        actorUserId: gucs.userId ?? null,
        afterSummary: { okRows: committedOk, errorRows, entity: loaded.job.entity },
      });
    });
  } catch (error) {
    await failJob(db, gucs, id, error instanceof Error ? error.message : "import failed");
  }
}

async function updateProgress(
  db: TenantDatabase,
  gucs: TenantGucs,
  id: string,
  processed: number,
  okRows: number,
  errors: RowError[],
): Promise<void> {
  await db.runInTenantTx(gucs, async (tx) => {
    await tx`
      update import_jobs set processed_rows = ${processed}, ok_rows = ${okRows},
        errors = ${tx.json(errors as never)}
      where id = ${id}
    `;
  });
}

async function failJob(
  db: TenantDatabase,
  gucs: TenantGucs,
  id: string,
  message: string,
): Promise<void> {
  await db.runInTenantTx(gucs, async (tx) => {
    await tx`update import_jobs set status = 'failed', message = ${message}, finished_at = now()
             where id = ${id}`;
  });
}

// --- job reads -------------------------------------------------------------

export async function getJob(ctx: RouteContext, id: string): Promise<ImportJob> {
  const job = await loadJob(ctx.tx, id);
  if (!job) throw new NotFoundError(`import job ${id} not found`);
  return toJob(job);
}

export async function listJobs(ctx: RouteContext): Promise<ImportJob[]> {
  const rows = (await ctx.tx`
    select ${ctx.tx.unsafe(JOB_COLS)} from import_jobs order by created_at desc limit 100
  `) as unknown as JobRow[];
  return rows.map(toJob);
}

// --- saved mappings --------------------------------------------------------

interface MappingRow {
  id: string;
  entity: string;
  name: string;
  mapping: { columns?: Record<string, string> };
}
const toMapping = (r: MappingRow): ImportMapping => ({
  id: r.id,
  entity: r.entity as ImportMapping["entity"],
  name: r.name,
  columns: r.mapping?.columns ?? {},
});

export async function createMapping(
  ctx: RouteContext,
  body: CreateImportMapping,
): Promise<ImportMapping> {
  requireSpec(body.entity);
  const payload = { entity: body.entity, columns: body.columns };
  const rows = (await ctx.tx`
    insert into import_mappings (tenant_id, entity, name, mapping)
    values (nullif(current_setting('app.tenant_id', true), '')::uuid,
      ${body.entity}, ${body.name}, ${ctx.tx.json(payload as never)})
    on conflict (tenant_id, entity, name) do update set mapping = excluded.mapping, updated_at = now()
    returning id, entity, name, mapping
  `) as unknown as MappingRow[];
  return toMapping(rows[0] as MappingRow);
}

export async function listMappings(ctx: RouteContext, entity?: string): Promise<ImportMapping[]> {
  const rows = (await ctx.tx`
    select id, entity, name, mapping from import_mappings
    where ${entity ? ctx.tx`entity = ${entity}` : ctx.tx`true`}
    order by entity, name
  `) as unknown as MappingRow[];
  return rows.map(toMapping);
}

// --- templates and export --------------------------------------------------

export function buildTemplate(entity: string, format: ImportFormat): FileDownloadResponse {
  const spec = requireSpec(entity);
  const grid: Grid = [templateHeader(spec), templateExampleRow(spec)];
  return toDownload(`${entity}-template`, grid, format);
}

export async function exportEntity(
  ctx: RouteContext,
  entity: string,
  format: ImportFormat,
): Promise<FileDownloadResponse> {
  requireSpec(entity);
  const adapter = ADAPTERS[entity];
  if (!adapter) throw new BadRequestError(`unknown export entity "${entity}"`);
  const grid = await adapter.exportGrid(ctx.tx);
  await record(ctx.tx, ctx.tenantId, {
    action: "data.export",
    entityType: entity,
    actorUserId: ctx.userId ?? null,
    afterSummary: { entity, rows: Math.max(0, grid.length - 1) },
  });
  return toDownload(entity, grid, format);
}

function toDownload(baseName: string, grid: Grid, format: ImportFormat): FileDownloadResponse {
  const bytes = encodeFromGrid(grid, format);
  return {
    filename: `${baseName}.${extensionFor(format)}`,
    contentType: contentTypeFor(format),
    contentBase64: toBase64(bytes),
  };
}

// --- base64 / buffer helpers ----------------------------------------------

function decodeBase64(b64: string): Uint8Array {
  return new Uint8Array(Buffer.from(b64, "base64"));
}
function toBase64(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}
function toBuffer(bytes: Uint8Array): Buffer {
  return Buffer.from(bytes);
}
