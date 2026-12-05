import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";

/**
 * Emit the OpenAPI document generated from the Zod route schemas to
 * `packages/sdk/openapi.json`. The typed SDK is generated from this spec
 * (`packages/sdk` `generate`). No database connection is needed — the app is
 * built and made ready but never listens, so a placeholder DATABASE_URL is fine.
 */
process.env.DATABASE_URL ??= "postgres://placeholder:placeholder@localhost:5432/placeholder";

const here = dirname(fileURLToPath(import.meta.url));
const out = resolve(here, "../../../packages/sdk/openapi.json");

const { app } = await buildApp(loadConfig());
await app.ready();
const spec = app.swagger();
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, `${JSON.stringify(spec, null, 2)}\n`, "utf8");
await app.close();
console.info(`OpenAPI spec written to ${out}`);
