/**
 * Agent v0 commands (ADR-0004 deliverables): provision, deprovision, update,
 * backup, restore, rotate-secret. Each is an orchestration over `docker`,
 * `psql`/`pg_dump`/`pg_restore` and `wal-g`, driven by an injected `Runner` so
 * the control flow can be exercised without those binaries present.
 *
 * The full multi-customer scheduler and maintenance windows are T39; v0 runs a
 * command for one customer (or, for `update`, every customer on the cell once).
 */
import { mkdir, writeFile } from "node:fs/promises";
import { join } from "node:path";
import type { AgentConfig } from "./config.js";
import type { Runner } from "./exec.js";
import { logger as defaultLogger, type Logger } from "./logger.js";
import type { Manifest } from "./manifest.js";
import { bundleUrl, fetchVerifiedManifest } from "./release-store.js";
import { assertSlug, generateCustomerSecrets, renderCustomerEnv, roleNames } from "./secrets.js";
import { loadState, recordVersion, saveState } from "./state.js";
import { buildDockerEffects } from "./update/effects.js";
import { runUpdate, type UpdateResult } from "./update/state-machine.js";

export interface CommandDeps {
  config: AgentConfig;
  run: Runner;
  log?: Logger;
  /** List the slugs of customers present on the cell (compose dirs). */
  listCustomers: () => Promise<string[]>;
  fetcher?: typeof fetch;
}

function psqlAdmin(run: Runner, sql: string): Promise<unknown> {
  // Superuser maintenance connection (cluster owner). Never the app role.
  return run("psql", ["--no-psqlrc", "--set=ON_ERROR_STOP=1", "-c", sql]);
}

/** Provision a new customer: roles, DB, migrations, secrets, compose, routing, health. */
export async function provision(deps: CommandDeps, slug: string): Promise<void> {
  assertSlug(slug);
  const log = deps.log ?? defaultLogger;
  const roles = roleNames(slug);
  const secrets = generateCustomerSecrets();
  log.info("provision.start", { slug });

  // 1-2. Roles (CONNECT revoked from PUBLIC by the DB step below) and DB.
  await psqlAdmin(
    deps.run,
    `CREATE ROLE ${roles.migrator} LOGIN PASSWORD '${secrets.migratorDbPassword}'`,
  );
  await psqlAdmin(deps.run, `CREATE ROLE ${roles.app} LOGIN PASSWORD '${secrets.appDbPassword}'`);
  await psqlAdmin(
    deps.run,
    `CREATE ROLE ${roles.readonly} LOGIN PASSWORD '${secrets.readonlyDbPassword}'`,
  );
  await psqlAdmin(deps.run, `CREATE DATABASE ${roles.database} OWNER ${roles.migrator}`);
  await psqlAdmin(deps.run, `REVOKE CONNECT ON DATABASE ${roles.database} FROM PUBLIC`);
  await psqlAdmin(
    deps.run,
    `GRANT CONNECT ON DATABASE ${roles.database} TO ${roles.app}, ${roles.readonly}, ${roles.migrator}`,
  );

  // 3-4. Secrets written root-only; env for this customer's API process.
  const dir = join(deps.config.cellDir, "customers", slug);
  await mkdir(dir, { recursive: true });
  const env = renderCustomerEnv({
    slug,
    secrets,
    pgHost: deps.config.pgHost,
    pgPort: deps.config.pgPort,
  });
  await writeFile(join(dir, ".env"), env, { mode: 0o600 });

  // 5. Migrations run as the migrator role (DDL), then the app role is granted
  //    only DML + RLS-scoped access by the migration's own grants (packages/db).
  await deps.run("docker", [
    "compose",
    "-f",
    join(dir, "compose.yml"),
    "run",
    "--rm",
    "migrator",
    "pnpm",
    "--filter",
    "db",
    "migrate",
  ]);

  // 6-7. Start the customer's containers and add the Caddy route (reload).
  await deps.run("docker", ["compose", "-f", join(dir, "compose.yml"), "up", "-d"]);
  await deps.run("docker", [
    "compose",
    "-f",
    join(deps.config.cellDir, "compose.caddy.yml"),
    "exec",
    "-T",
    "caddy",
    "caddy",
    "reload",
    "--config",
    "/etc/caddy/Caddyfile",
  ]);

  log.info("provision.done", { slug, database: roles.database });
}

/** Deprovision a customer: stop containers, remove route, archive (never drop) data. */
export async function deprovision(deps: CommandDeps, slug: string): Promise<void> {
  assertSlug(slug);
  const log = deps.log ?? defaultLogger;
  const dir = join(deps.config.cellDir, "customers", slug);
  log.warn("deprovision.start", { slug });
  await deps.run("docker", ["compose", "-f", join(dir, "compose.yml"), "down"]);
  // A final dump before the DB is taken offline, for data portability (ADR-0003).
  await backup(deps, slug);
  log.warn("deprovision.done", { slug });
}

/** Take an on-demand backup of one customer (WAL-G base + encrypted dump). */
export async function backup(deps: CommandDeps, slug: string): Promise<string> {
  assertSlug(slug);
  const log = deps.log ?? defaultLogger;
  const id = `manual-${slug}-${Date.now()}`;
  const dir = join(deps.config.cellDir, "backups", slug);
  await mkdir(dir, { recursive: true });
  await deps.run("wal-g", ["backup-push", "/var/lib/postgresql/data"], {
    env: { WALG_SCOPE: slug },
  });
  await deps.run("pg_dump", ["--format=custom", `--file=${join(dir, `${id}.dump`)}`, `db_${slug}`]);
  log.info("backup.done", { slug, id });
  return id;
}

/** Restore one customer from a named dump (RTO ≤ 1 h; see restore-customer-dump.md). */
export async function restore(deps: CommandDeps, slug: string, dumpId: string): Promise<void> {
  assertSlug(slug);
  const log = deps.log ?? defaultLogger;
  const dumpPath = join(deps.config.cellDir, "backups", slug, `${dumpId}.dump`);
  log.warn("restore.start", { slug, dumpId });
  await deps.run("pg_restore", ["--clean", "--if-exists", `--dbname=db_${slug}`, dumpPath]);
  log.warn("restore.done", { slug, dumpId });
}

/** Rotate one customer's generated secrets and restart its API process. */
export async function rotateSecret(deps: CommandDeps, slug: string): Promise<void> {
  assertSlug(slug);
  const log = deps.log ?? defaultLogger;
  const roles = roleNames(slug);
  const secrets = generateCustomerSecrets();
  const dir = join(deps.config.cellDir, "customers", slug);
  log.warn("rotate-secret.start", { slug });
  await psqlAdmin(deps.run, `ALTER ROLE ${roles.app} PASSWORD '${secrets.appDbPassword}'`);
  await psqlAdmin(
    deps.run,
    `ALTER ROLE ${roles.readonly} PASSWORD '${secrets.readonlyDbPassword}'`,
  );
  await psqlAdmin(
    deps.run,
    `ALTER ROLE ${roles.migrator} PASSWORD '${secrets.migratorDbPassword}'`,
  );
  const env = renderCustomerEnv({
    slug,
    secrets,
    pgHost: deps.config.pgHost,
    pgPort: deps.config.pgPort,
  });
  await writeFile(join(dir, ".env"), env, { mode: 0o600 });
  await deps.run("docker", [
    "compose",
    "-f",
    join(dir, "compose.yml"),
    "up",
    "-d",
    "--force-recreate",
    "api",
    "worker",
  ]);
  log.warn("rotate-secret.done", { slug });
}

export interface UpdateReport {
  version: string;
  applied: Array<{ slug: string; result: UpdateResult }>;
  skipped: string[];
  noop?: "frozen" | "current";
}

/**
 * Update the whole cell to the channel's current signed release. Fetches and
 * verifies the manifest, honours the channel freeze, and runs the update state
 * machine per customer, recording the new version in agent state on success.
 */
export async function update(deps: CommandDeps): Promise<UpdateReport> {
  const log = deps.log ?? defaultLogger;
  const { config } = deps;

  const manifest = await fetchVerifiedManifest({
    baseUrl: config.releaseStoreUrl,
    channel: config.channel,
    publicKey: config.releasePublicKey,
    fetcher: deps.fetcher,
  });

  if (manifest.frozen) {
    log.warn("update.frozen", { channel: config.channel, version: manifest.version });
    return { version: manifest.version, applied: [], skipped: [], noop: "frozen" };
  }

  const state = await loadState(config.cellDir);
  const customers = await deps.listCustomers();
  const bundleDir = join(config.cellDir, "bundles", manifest.version);

  const report: UpdateReport = { version: manifest.version, applied: [], skipped: [] };
  let nextState = state;

  // Only download once per cell, and only if at least one customer needs it.
  const needsUpdate = customers.some((slug) => state.customers[slug]?.version !== manifest.version);
  if (needsUpdate) {
    await downloadBundles(deps, manifest, bundleDir);
  }

  for (const slug of customers) {
    const previousVersion = state.customers[slug]?.version;
    if (previousVersion === manifest.version) {
      report.skipped.push(slug);
      continue;
    }
    const effects = buildDockerEffects({
      slug,
      manifest,
      bundleDir,
      cellDir: config.cellDir,
      run: deps.run,
      log,
      previousVersion,
    });
    const result = await runUpdate(effects);
    report.applied.push({ slug, result });
    if (result.outcome === "updated") {
      nextState = recordVersion(nextState, slug, manifest.version);
    } else {
      log.error("update.customer.failed", { slug, outcome: result.outcome, error: result.error });
    }
  }

  await saveState(config.cellDir, nextState);
  return report;
}

/**
 * Download every bundle named in the (already signature-verified) manifest into
 * `bundleDir`, so the update effects can load them by digest. The manifest is
 * the trust anchor: `effects.loadImages` still checks each loaded image id
 * against the manifest digest, so a swapped bundle is refused.
 */
async function downloadBundles(
  deps: CommandDeps,
  manifest: Manifest,
  bundleDir: string,
): Promise<void> {
  const fetcher = deps.fetcher ?? fetch;
  const log = deps.log ?? defaultLogger;
  await mkdir(bundleDir, { recursive: true });
  for (const image of manifest.images) {
    const url = bundleUrl(deps.config.releaseStoreUrl, deps.config.channel, image.bundle);
    const dest = join(bundleDir, image.bundle.split("/").pop() ?? `${image.name}.tar.zst`);
    log.info("update.download", { image: image.name, bundle: image.bundle });
    const res = await fetcher(url);
    if (!res.ok) throw new Error(`bundle fetch failed for ${image.name}: HTTP ${res.status}`);
    await writeFile(dest, Buffer.from(await res.arrayBuffer()));
  }
}
