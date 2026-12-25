import { type Sql, seedDemoTenant } from "@comdigit/db";
import { provisionTestCustomer, type TestCustomer } from "@comdigit/db/testing";
import type { FastifyInstance } from "fastify";
import { uuidv7 } from "uuidv7";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../app.js";
import type { AppConfig } from "../../config.js";
import { headerIdentity } from "../../test-support.js";

/**
 * T16 server acceptance against a real database: the dry run (validation report,
 * no changes), idempotent commit (a re-run doesn't duplicate), row-level errors
 * with row/column/reason (format + referential), formula-injection-safe export,
 * and templates. Cross-tenant isolation of import_jobs / import_mappings is
 * proven by the generated suite in packages/db.
 */

let customer: TestCustomer;
let appSql: Sql;
let app: FastifyInstance;

const tenant = uuidv7();
const user = uuidv7();

function configFor(databaseUrl: string): AppConfig {
  return {
    nodeEnv: "test",
    isProduction: false,
    roles: ["api"],
    runsApi: true,
    runsWorker: false,
    host: "127.0.0.1",
    port: 0,
    logLevel: "silent",
    databaseUrl,
    pgbossDatabaseUrl: databaseUrl,
    corsOrigins: [],
    cookieSecret: "test-cookie-secret-abcdef",
    bodyLimit: 16_777_216,
    auth: {
      appName: "COMDIGIT POS",
      secret: "test-auth-secret-abcdef-123456",
      baseURL: "http://localhost:3000",
      basePath: "/api/auth",
      trustedOrigins: ["http://localhost:3000"],
      require2fa: false,
      totpIssuer: "COMDIGIT POS",
      breachedPasswordCheck: false,
      minPasswordLength: 10,
      sessionIdleTimeoutSeconds: 28_800,
      sessionAbsoluteTimeoutSeconds: 43_200,
      sessionRefreshSeconds: 3_600,
    },
    email: {
      provider: "capture",
      from: "no-reply@comdigit.test",
      smtpHost: "localhost",
      smtpPort: 1025,
      smtpSecure: false,
    },
    tenant: { tenantId: undefined, multiTenant: true },
    licencePublicKey: "unused-in-this-test",
  };
}

function req(method: "GET" | "POST", url: string, opts: { payload?: unknown } = {}) {
  const headers: Record<string, string> = { "x-tenant-id": tenant, "x-user-id": user };
  if (opts.payload !== undefined) headers["content-type"] = "application/json";
  return app.inject({
    method,
    url,
    headers,
    ...(opts.payload !== undefined ? { payload: opts.payload as object } : {}),
  });
}

const b64 = (csv: string) => Buffer.from(csv, "utf8").toString("base64");

/** Number of products matching a search term (indexed catalogue search, T13). */
async function searchCount(q: string): Promise<number> {
  const res = await req("GET", `/catalog/search?q=${encodeURIComponent(q)}`);
  expect(res.statusCode).toBe(200);
  return res.json().results.length;
}

/** Upload a CSV and return the (validated) job. */
async function upload(entity: string, columns: Record<string, string>, csv: string) {
  const res = await req("POST", "/data/imports", {
    payload: {
      entity,
      format: "csv",
      filename: `${entity}.csv`,
      mapping: { entity, columns },
      contentBase64: b64(csv),
    },
  });
  expect(res.statusCode).toBe(201);
  return res.json().job;
}

/** Commit a job and poll until it leaves the committing state. */
async function commitAndWait(id: string) {
  const res = await req("POST", `/data/imports/${id}/commit`);
  expect(res.statusCode).toBe(200);
  for (let i = 0; i < 100; i++) {
    const got = await req("GET", `/data/imports/${id}`);
    const job = got.json().job;
    if (job.status === "committed" || job.status === "failed") return job;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("import did not finish in time");
}

const PRODUCT_COLS = {
  sku: "SKU",
  name: "Name",
  categoryCode: "Category",
  taxClassCode: "Tax",
};

beforeAll(async () => {
  customer = await provisionTestCustomer();
  appSql = customer.app();
  await appSql`INSERT INTO "user" (id, name, email, email_verified) VALUES (${user}, 'u', ${`${user}@x.test`}, true)`;
  await seedDemoTenant(appSql, {
    tenantId: tenant,
    name: "Import Shop",
    members: [{ userId: user, roleKeys: ["owner"], defaultLocationCode: "MAIN" }],
  });
  ({ app } = await buildApp(configFor(customer.creds.roles.app.url), {
    testIdentity: headerIdentity,
  }));
  await app.ready();
}, 90_000);

afterAll(async () => {
  await app?.close();
  await customer?.cleanup();
});

describe("entities + template", () => {
  it("lists the catalogue entities and serves a template", async () => {
    const entities = await req("GET", "/data/entities");
    expect(entities.statusCode).toBe(200);
    const ids = entities.json().entities.map((e: { id: string }) => e.id);
    expect(ids).toContain("products");

    const tmpl = await req("GET", "/data/template?entity=products&format=csv");
    expect(tmpl.statusCode).toBe(200);
    const csv = Buffer.from(tmpl.json().contentBase64, "base64").toString("utf8");
    expect(csv.split(/\r?\n/)[0]).toContain("SKU");
  });
});

describe("dry run", () => {
  it("reports good and bad rows with row/column/reason and makes no changes", async () => {
    const csv = "SKU,Name,Tax\nDRY-1,Good,\n,No SKU,\n";
    const job = await upload("products", PRODUCT_COLS, csv);
    expect(job.status).toBe("validated");
    expect(job.okRows).toBe(1);
    expect(job.errorRows).toBe(1);
    const e = job.errors[0];
    expect(e.row).toBe(3);
    expect(e.column).toBe("SKU");
    expect(e.reason).toMatch(/required/i);

    // No product was created by the dry run.
    expect(await searchCount("DRY-1")).toBe(0);
  });
});

describe("commit + idempotent re-run", () => {
  it("creates products, is idempotent, and reports referential errors", async () => {
    const csv = "SKU,Name,Tax\nP-100,Alpha,\nP-101,Beta,\nP-102,Gamma,\n";
    const first = await commitAndWait((await upload("products", PRODUCT_COLS, csv)).id);
    expect(first.status).toBe("committed");
    expect(first.okRows).toBe(3);

    const count1 = await searchCount("P-10");
    expect(count1).toBeGreaterThanOrEqual(3);

    // Re-run the same file: updates, never duplicates.
    const second = await commitAndWait((await upload("products", PRODUCT_COLS, csv)).id);
    expect(second.status).toBe("committed");
    expect(await searchCount("P-10")).toBe(count1);

    // A referential error (unknown category) is reported with row + column.
    const bad = "SKU,Name,Category\nP-200,WithCat,NOPE\n";
    const refJob = await commitAndWait(
      (await upload("products", { sku: "SKU", name: "Name", categoryCode: "Category" }, bad)).id,
    );
    expect(refJob.status).toBe("committed");
    expect(refJob.errorRows).toBe(1);
    expect(refJob.errors[0].column).toBe("Category code");
    expect(refJob.errors[0].reason).toMatch(/unknown/i);
  });
});

describe("prices import writes rows, not edited balances", () => {
  it("imports a base price for a product's default variant", async () => {
    await commitAndWait(
      (await upload("products", { sku: "SKU", name: "Name" }, "SKU,Name\nPRICED-1,Priced\n")).id,
    );
    const job = await commitAndWait(
      (
        await upload(
          "prices",
          { variantSku: "Variant SKU", unitPrice: "Price" },
          "Variant SKU,Price\nPRICED-1,250.00\n",
        ).then((j) => j)
      ).id,
    );
    expect(job.status).toBe("committed");
    expect(job.okRows).toBe(1);

    const exp = await req("GET", "/data/export?entity=prices&format=csv");
    const csv = Buffer.from(exp.json().contentBase64, "base64").toString("utf8");
    expect(csv).toContain("PRICED-1");
    expect(csv).toContain("250.00");
  });
});

describe("formula-injection-safe export", () => {
  it("escapes cells that begin with = + - @ on CSV export", async () => {
    await commitAndWait(
      (await upload("products", { sku: "SKU", name: "Name" }, "SKU,Name\nFX-1,=SUM(A1)\n")).id,
    );
    const exp = await req("GET", "/data/export?entity=products&format=csv");
    expect(exp.statusCode).toBe(200);
    const csv = Buffer.from(exp.json().contentBase64, "base64").toString("utf8");
    // The dangerous value is neutralised with a leading quote.
    expect(csv).toContain("'=SUM(A1)");
    expect(csv).not.toMatch(/(^|,)=SUM\(A1\)/m);
  });
});
