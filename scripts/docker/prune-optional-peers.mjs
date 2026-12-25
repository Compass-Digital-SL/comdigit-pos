#!/usr/bin/env node
/**
 * Removes packages that only OPTIONAL peer dependencies pull into a
 * `pnpm install --prod` tree. pnpm links an optional peer whenever any other
 * workspace package installs it, so better-auth drags next, vitest and
 * drizzle-kit (hence esbuild and typescript) into the API image although the
 * API never loads them.
 *
 * Walks dependencies, optionalDependencies and required peers from the given
 * workspace packages and deletes every virtual-store entry it cannot reach. An
 * optional peer that is also a real dependency (drizzle-orm -> postgres) stays.
 *
 * Usage (image build only, from the repo root):
 *   node scripts/docker/prune-optional-peers.mjs apps/api
 */
import { existsSync, lstatSync, readdirSync, readFileSync, realpathSync, rmSync } from "node:fs";
import { dirname, join, relative, sep } from "node:path";

const root = realpathSync(process.cwd());
const store = join(root, "node_modules", ".pnpm");
const importers = process.argv.slice(2);
if (importers.length === 0 || !existsSync(store)) {
  console.error("usage: prune-optional-peers.mjs <workspace-package-dir>... (needs node_modules/.pnpm)");
  process.exit(2);
}

const readManifest = (dir) => JSON.parse(readFileSync(join(dir, "package.json"), "utf8"));

/** Resolve `name` from a package's real directory, walking up like Node does. */
function resolveFrom(dir, name) {
  for (let at = dir; at.startsWith(root); at = dirname(at)) {
    const candidate = join(at, "node_modules", name);
    if (existsSync(candidate)) return realpathSync(candidate);
  }
  return undefined;
}

const seen = new Set();
const queue = importers.map((dir) => realpathSync(join(root, dir)));
while (queue.length > 0) {
  const dir = queue.pop();
  if (seen.has(dir)) continue;
  seen.add(dir);
  const manifest = readManifest(dir);
  const optional = manifest.optionalDependencies ?? {};
  const required = new Set(Object.keys(manifest.dependencies ?? {}));
  for (const name of Object.keys(manifest.peerDependencies ?? {})) {
    if (!manifest.peerDependenciesMeta?.[name]?.optional) required.add(name);
  }
  for (const name of new Set([...required, ...Object.keys(optional)])) {
    const target = resolveFrom(dir, name);
    if (target) queue.push(target);
    else if (!(name in optional)) throw new Error(`${manifest.name}: cannot resolve ${name}`);
  }
}

const storeEntry = (dir) => relative(store, dir).split(sep)[0];
const keep = new Set([...seen].filter((dir) => dir.startsWith(store + sep)).map(storeEntry));

let removed = 0;
for (const entry of readdirSync(store, { withFileTypes: true })) {
  if (!entry.isDirectory() || entry.name === "node_modules" || keep.has(entry.name)) continue;
  rmSync(join(store, entry.name), { recursive: true });
  removed += 1;
}

/** Drop the links that pointed at removed entries. */
function dropDanglingLinks(modulesDir) {
  if (!existsSync(modulesDir)) return;
  for (const name of readdirSync(modulesDir)) {
    const path = join(modulesDir, name);
    if (lstatSync(path).isSymbolicLink()) {
      if (!existsSync(path)) rmSync(path);
    } else if (name.startsWith("@")) dropDanglingLinks(path);
  }
}
dropDanglingLinks(join(root, "node_modules"));
dropDanglingLinks(join(store, "node_modules"));
for (const name of keep) dropDanglingLinks(join(store, name, "node_modules"));

console.log(`prune-optional-peers: kept ${keep.size}, removed ${removed} store entries`);
