// SDK generator. Reads the OpenAPI document emitted from the API's Zod route
// schemas (packages/sdk/openapi.json, produced by `pnpm --filter api
// openapi:emit`) and generates a typed endpoint manifest. This is the wired-up
// generation step; the full typed client grows as modules add routes (T05
// deliverable). Run: `pnpm --filter @comdigit/sdk generate`.
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const here = dirname(fileURLToPath(import.meta.url));
const specPath = resolve(here, "../openapi.json");
const outPath = resolve(here, "../src/generated/endpoints.ts");

const METHODS = ["get", "post", "put", "patch", "delete"];

const spec = JSON.parse(readFileSync(specPath, "utf8"));

/** @type {{operationId:string;method:string;path:string;summary:string|undefined}[]} */
const endpoints = [];
for (const [path, item] of Object.entries(spec.paths ?? {})) {
  for (const method of METHODS) {
    const op = item[method];
    if (!op) continue;
    const operationId =
      op.operationId ?? `${method}_${path.replace(/[/{}:]+/g, "_").replace(/^_|_$/g, "")}`;
    endpoints.push({ operationId, method: method.toUpperCase(), path, summary: op.summary });
  }
}
endpoints.sort((a, b) => (a.path + a.method).localeCompare(b.path + b.method));

const lines = [
  "// AUTO-GENERATED from packages/sdk/openapi.json by scripts/generate.mjs.",
  "// Do not edit by hand — run `pnpm --filter @comdigit/sdk generate`.",
  "",
  'export type HttpMethod = "GET" | "POST" | "PUT" | "PATCH" | "DELETE";',
  "",
  "export interface ApiEndpoint {",
  "  operationId: string;",
  "  method: HttpMethod;",
  "  path: string;",
  "  summary?: string;",
  "}",
  "",
  "export const endpoints = [",
  ...endpoints.map(
    (e) =>
      `  { operationId: ${JSON.stringify(e.operationId)}, method: ${JSON.stringify(e.method)}, path: ${JSON.stringify(e.path)}${e.summary ? `, summary: ${JSON.stringify(e.summary)}` : ""} },`,
  ),
  "] as const satisfies readonly ApiEndpoint[];",
  "",
  'export type EndpointOperationId = (typeof endpoints)[number]["operationId"];',
  "",
];

mkdirSync(dirname(outPath), { recursive: true });
writeFileSync(outPath, `${lines.join("\n")}\n`, "utf8");
console.info(`Generated ${endpoints.length} endpoint(s) → ${outPath}`);
