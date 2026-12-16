import {
  CreateImportJob,
  CreateImportMapping,
  ExportQuery,
  FileDownloadResponse,
  ImportJobParams,
  ImportJobResponse,
  ImportMappingResponse,
  ListImportEntitiesResponse,
  ListImportJobsResponse,
  ListImportMappingsQuery,
  ListImportMappingsResponse,
  TemplateQuery,
} from "@comdigit/contracts";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";
import * as svc from "./service.js";

/**
 * The `data` module's routes (T16) — import/export and data migration tooling.
 * `data` is an always-on onboarding module, so there is no licence guard; reads
 * and imports require `data.import`, exports `data.export` (both audited). The
 * upload route carries a raised body limit for large onboarding files; every
 * route still declares its module, permission, rate class and Zod schemas.
 */

const IMPORT = { module: "data", permission: "data.import" } as const;
const EXPORT = { module: "data", permission: "data.export" } as const;

/** 64 MiB — a large onboarding workbook as base64; far above the 1 MiB default. */
const UPLOAD_BODY_LIMIT = 64 * 1024 * 1024;

const routes: AnyRouteDef[] = [
  defineRoute({
    method: "GET",
    url: "/data/entities",
    ...IMPORT,
    rateClass: "read",
    summary: "List the entities the importer/exporter understands.",
    schema: { response: ListImportEntitiesResponse },
    handler: async () => ({ entities: svc.listEntities() }),
  }),
  defineRoute({
    method: "POST",
    url: "/data/imports",
    ...IMPORT,
    rateClass: "write",
    bodyLimit: UPLOAD_BODY_LIMIT,
    summary: "Upload a file and run the dry run (no changes committed).",
    schema: { body: CreateImportJob, response: ImportJobResponse },
    handler: async (ctx, i) => {
      const job = await svc.createImportJob(ctx, i.body);
      ctx.reply.code(201);
      return { job };
    },
  }),
  defineRoute({
    method: "GET",
    url: "/data/imports",
    ...IMPORT,
    rateClass: "read",
    summary: "List recent import jobs.",
    schema: { response: ListImportJobsResponse },
    handler: async (ctx) => ({ jobs: await svc.listJobs(ctx) }),
  }),
  defineRoute({
    method: "GET",
    url: "/data/imports/:id",
    ...IMPORT,
    rateClass: "read",
    summary: "Get an import job's status and report.",
    schema: { params: ImportJobParams, response: ImportJobResponse },
    handler: async (ctx, i) => ({ job: await svc.getJob(ctx, i.params.id) }),
  }),
  defineRoute({
    method: "POST",
    url: "/data/imports/:id/commit",
    ...IMPORT,
    rateClass: "write",
    summary: "Commit the good rows of a validated import (runs in the background).",
    schema: { params: ImportJobParams, response: ImportJobResponse },
    handler: async (ctx, i) => {
      const job = await svc.startCommit(ctx, i.params.id);
      // Kick the background run; it opens its own transactions per batch.
      const db = ctx.request.server.tenantDb;
      const gucs = { tenantId: ctx.tenantId, userId: ctx.userId, locationId: ctx.locationId };
      void svc.runCommit(db, gucs, job.id).catch((err) => {
        ctx.request.log.error({ err, jobId: job.id }, "import commit failed");
      });
      // The background task claims the job (validated → committing); reflect that
      // in the response so the wizard shows progress immediately.
      return { job: { ...job, status: "committing" as const, dryRun: false } };
    },
  }),
  defineRoute({
    method: "GET",
    url: "/data/mappings",
    ...IMPORT,
    rateClass: "read",
    summary: "List saved column mappings.",
    schema: { query: ListImportMappingsQuery, response: ListImportMappingsResponse },
    handler: async (ctx, i) => ({ mappings: await svc.listMappings(ctx, i.query.entity) }),
  }),
  defineRoute({
    method: "POST",
    url: "/data/mappings",
    ...IMPORT,
    rateClass: "write",
    summary: "Save (or replace) a named column mapping.",
    schema: { body: CreateImportMapping, response: ImportMappingResponse },
    handler: async (ctx, i) => {
      const mapping = await svc.createMapping(ctx, i.body);
      ctx.reply.code(201);
      return { mapping };
    },
  }),
  defineRoute({
    method: "GET",
    url: "/data/template",
    ...IMPORT,
    rateClass: "read",
    summary: "Download a blank import template for an entity.",
    schema: { query: TemplateQuery, response: FileDownloadResponse },
    handler: async (_ctx, i) => svc.buildTemplate(i.query.entity, i.query.format),
  }),
  defineRoute({
    method: "GET",
    url: "/data/export",
    ...EXPORT,
    rateClass: "read",
    summary: "Export an entity's current rows (formula-injection safe).",
    schema: { query: ExportQuery, response: FileDownloadResponse },
    handler: async (ctx, i) => svc.exportEntity(ctx, i.query.entity, i.query.format),
  }),
];

export const dataRoutes: AnyRouteDef[] = routes;
