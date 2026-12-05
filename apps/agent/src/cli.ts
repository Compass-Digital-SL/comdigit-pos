#!/usr/bin/env node
/**
 * `comdigit-agent` CLI (T06 agent v0).
 *
 * Usage:
 *   comdigit-agent update
 *   comdigit-agent provision   <slug>
 *   comdigit-agent deprovision <slug>
 *   comdigit-agent backup      <slug>
 *   comdigit-agent restore     <slug> <dump-id>
 *   comdigit-agent rotate-secret <slug>
 *
 * Configuration comes from the environment (see config.ts). Operational logs go
 * to stderr as NDJSON; command results go to stdout.
 */
import { readdir } from "node:fs/promises";
import { join } from "node:path";
import { pathToFileURL } from "node:url";
import { parseArgs } from "node:util";
import * as commands from "./commands.js";
import { loadConfig } from "./config.js";
import { execFileAsync } from "./exec.js";
import { logger } from "./logger.js";

const USAGE = `comdigit-agent <command> [args]

Commands:
  update                      Update the cell to the channel's current signed release
  provision     <slug>        Provision a new customer on this cell
  deprovision   <slug>        Stop a customer and take a final export
  backup        <slug>        Take an on-demand backup of one customer
  restore       <slug> <id>   Restore one customer from a named dump
  rotate-secret <slug>        Rotate a customer's generated secrets

Configuration is read from the environment (AGENT_* variables).`;

async function listCustomers(cellDir: string): Promise<string[]> {
  try {
    const entries = await readdir(join(cellDir, "customers"), { withFileTypes: true });
    return entries.filter((e) => e.isDirectory()).map((e) => e.name);
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === "ENOENT") return [];
    throw err;
  }
}

export async function main(argv: string[]): Promise<number> {
  const { positionals } = parseArgs({ args: argv, allowPositionals: true, strict: false });
  const [command, ...rest] = positionals;

  if (!command || command === "help" || command === "--help") {
    process.stdout.write(`${USAGE}\n`);
    return command ? 0 : 1;
  }

  const config = loadConfig();
  const deps: commands.CommandDeps = {
    config,
    run: execFileAsync,
    log: logger,
    listCustomers: () => listCustomers(config.cellDir),
  };

  const needSlug = (): string => {
    const slug = rest[0];
    if (!slug) throw new Error(`"${command}" needs a <slug> argument`);
    return slug;
  };

  switch (command) {
    case "update": {
      const report = await commands.update(deps);
      process.stdout.write(`${JSON.stringify(report, null, 2)}\n`);
      const failed = report.applied.some((a) => a.result.outcome !== "updated");
      return failed ? 1 : 0;
    }
    case "provision":
      await commands.provision(deps, needSlug());
      return 0;
    case "deprovision":
      await commands.deprovision(deps, needSlug());
      return 0;
    case "backup": {
      const id = await commands.backup(deps, needSlug());
      process.stdout.write(`${id}\n`);
      return 0;
    }
    case "restore": {
      const slug = needSlug();
      const dumpId = rest[1];
      if (!dumpId) throw new Error('"restore" needs a <dump-id> argument');
      await commands.restore(deps, slug, dumpId);
      return 0;
    }
    case "rotate-secret":
      await commands.rotateSecret(deps, needSlug());
      return 0;
    default:
      process.stderr.write(`unknown command "${command}"\n\n${USAGE}\n`);
      return 1;
  }
}

// Run only when invoked directly (not when imported by a test).
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  main(process.argv.slice(2))
    .then((code) => process.exit(code))
    .catch((err: unknown) => {
      logger.error("cli.fatal", { error: err instanceof Error ? err.message : String(err) });
      process.exit(1);
    });
}
