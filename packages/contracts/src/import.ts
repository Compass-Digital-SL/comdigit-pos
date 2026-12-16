import { z } from "zod";

/**
 * Import/export DTOs (T16), shared by the API and its clients/SDK. An import is
 * a background job: upload a file (dry run) → read the validation report → commit
 * the good rows. The entity adapters that write the rows live in the API; these
 * cover the wire shapes — the entity/column metadata the wizard renders, the
 * column mapping, the job and its progress/error report, saved mappings and the
 * export payload.
 *
 * File bytes travel as base64 in JSON (like product images, T13), so every route
 * keeps its Zod request/response contract and the export download is assembled
 * client-side. Money/quantities inside a file are plain text the adapters parse
 * with `@comdigit/core` (never a float).
 */

/** The entities the importer/exporter understands (catalogue ships in T16). */
export const ImportEntityId = z.enum(["products", "categories", "variants", "barcodes", "prices"]);
export type ImportEntityId = z.infer<typeof ImportEntityId>;

export const ImportFormat = z.enum(["csv", "xlsx"]);
export type ImportFormat = z.infer<typeof ImportFormat>;

export const ColumnType = z.enum([
  "string",
  "integer",
  "decimal",
  "money",
  "boolean",
  "enum",
  "date",
]);

/** A field of an importable/exportable entity (describes the mapping UI + template). */
export const ImportColumn = z.object({
  key: z.string(),
  label: z.string(),
  type: ColumnType,
  required: z.boolean(),
  enumValues: z.array(z.string()).optional(),
  example: z.string().optional(),
});
export type ImportColumn = z.infer<typeof ImportColumn>;

/** An entity's shape: its columns and the natural key that makes a re-run idempotent. */
export const ImportEntity = z.object({
  id: ImportEntityId,
  label: z.string(),
  columns: z.array(ImportColumn),
  naturalKey: z.array(z.string()),
});
export type ImportEntity = z.infer<typeof ImportEntity>;

export const ListImportEntitiesResponse = z.object({ entities: z.array(ImportEntity) });

/** Maps each entity field key to the source file's header name. */
export const ColumnMapping = z.object({
  entity: ImportEntityId,
  columns: z.record(z.string(), z.string()),
});
export type ColumnMapping = z.infer<typeof ColumnMapping>;

/** One problem with one cell (or whole row); 1-based row number as in the file. */
export const RowError = z.object({
  row: z.number().int(),
  column: z.string().optional(),
  reason: z.string(),
});
export type RowError = z.infer<typeof RowError>;

export const ImportJobStatus = z.enum([
  "pending",
  "validating",
  "validated",
  "committing",
  "committed",
  "failed",
]);
export type ImportJobStatus = z.infer<typeof ImportJobStatus>;

/** A job's current state and its progress/error report. */
export const ImportJob = z.object({
  id: z.string().uuid(),
  entity: ImportEntityId,
  format: ImportFormat,
  filename: z.string().nullable(),
  status: ImportJobStatus,
  dryRun: z.boolean(),
  totalRows: z.number().int(),
  processedRows: z.number().int(),
  okRows: z.number().int(),
  errorRows: z.number().int(),
  duplicateRows: z.number().int(),
  /** Capped sample of row errors (the full set can be enormous). */
  errors: z.array(RowError),
  message: z.string().nullable(),
  createdAt: z.string(),
  startedAt: z.string().nullable(),
  finishedAt: z.string().nullable(),
});
export type ImportJob = z.infer<typeof ImportJob>;

export const ImportJobResponse = z.object({ job: ImportJob });
export const ListImportJobsResponse = z.object({ jobs: z.array(ImportJob) });

/** base64 of the uploaded file. Capped by the route's raised body limit (T16). */
const contentBase64 = z.string().max(90_000_000);

/** Upload a file and run the dry run (no changes committed). */
export const CreateImportJob = z.object({
  entity: ImportEntityId,
  format: ImportFormat,
  filename: z.string().max(260).optional(),
  mapping: ColumnMapping,
  contentBase64,
});
export type CreateImportJob = z.infer<typeof CreateImportJob>;

export const ImportJobParams = z.object({ id: z.string().uuid() });

/** Saved, reusable column mapping. */
export const ImportMapping = z.object({
  id: z.string().uuid(),
  entity: ImportEntityId,
  name: z.string(),
  columns: z.record(z.string(), z.string()),
});
export type ImportMapping = z.infer<typeof ImportMapping>;

export const CreateImportMapping = z.object({
  entity: ImportEntityId,
  name: z.string().min(1).max(120),
  columns: z.record(z.string(), z.string()),
});
export type CreateImportMapping = z.infer<typeof CreateImportMapping>;

export const ListImportMappingsQuery = z.object({ entity: ImportEntityId.optional() });
export const ImportMappingResponse = z.object({ mapping: ImportMapping });
export const ListImportMappingsResponse = z.object({ mappings: z.array(ImportMapping) });

/** Download a blank template (header + one example row) for an entity. */
export const TemplateQuery = z.object({ entity: ImportEntityId, format: ImportFormat });

/** Export an entity's current rows. */
export const ExportQuery = z.object({ entity: ImportEntityId, format: ImportFormat });

/** A generated file, returned as base64 so the client assembles the download. */
export const FileDownloadResponse = z.object({
  filename: z.string(),
  contentType: z.string(),
  contentBase64: z.string(),
});
export type FileDownloadResponse = z.infer<typeof FileDownloadResponse>;
