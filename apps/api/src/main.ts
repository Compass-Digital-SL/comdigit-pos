import { buildApp } from "./app.js";
import { loadConfig } from "./config.js";
import { TenantDatabase } from "./db.js";
import { buildWorker } from "./worker/index.js";

/**
 * Process entrypoint. Reads `ROLE` (ADR-0002) and starts the HTTP API, the
 * background worker, or both in one process (small instances). Installs a
 * graceful shutdown that drains in-flight work on SIGTERM/SIGINT.
 */
async function main(): Promise<void> {
  const config = loadConfig();
  const shutdown: { label: string; fn: () => Promise<void> }[] = [];

  if (config.runsApi) {
    const { app } = await buildApp(config);
    await app.listen({ host: config.host, port: config.port });
    app.log.info({ roles: config.roles }, `API listening on ${config.host}:${config.port}`);
    shutdown.push({ label: "http", fn: () => app.close() });
  }

  if (config.runsWorker) {
    const db = new TenantDatabase(config.databaseUrl);
    // Tenant discovery is a T05 stub (no tenants until T08 tenancy).
    const worker = await buildWorker({ config, db, tenants: async () => [] });
    shutdown.push({
      label: "worker",
      fn: async () => {
        await worker.stop();
        await db.close();
      },
    });
  }

  let shuttingDown = false;
  const onSignal = async (signal: string): Promise<void> => {
    if (shuttingDown) return;
    shuttingDown = true;
    console.info(`[shutdown] ${signal} received, draining…`);
    // Close in reverse order (worker before its db, http before worker).
    for (const { label, fn } of [...shutdown].reverse()) {
      try {
        await fn();
        console.info(`[shutdown] ${label} closed`);
      } catch (err) {
        console.error(`[shutdown] ${label} failed`, err);
      }
    }
    process.exit(0);
  };

  process.on("SIGTERM", () => void onSignal("SIGTERM"));
  process.on("SIGINT", () => void onSignal("SIGINT"));
}

main().catch((err: unknown) => {
  console.error("[api] fatal startup error", err);
  process.exit(1);
});
