/**
 * Real `UpdateEffects` for a cell, built from Docker Compose + Postgres + WAL-G.
 * The control flow lives in `state-machine.ts`; this file is the side-effecting
 * edge, kept thin so the machine stays fully testable with fakes.
 *
 * Every image is loaded by digest and the loaded id is checked against the
 * manifest digest, so a bundle whose content does not match the signed manifest
 * is refused even though the manifest signature already verified.
 */
import type { Runner } from "../exec.js";
import type { Logger } from "../logger.js";
import type { Image, Manifest } from "../manifest.js";
import type { BackupRef, UpdateEffects } from "./state-machine.js";

export interface EffectContext {
  slug: string;
  manifest: Manifest;
  /** Local directory holding the downloaded, verified bundle tarballs. */
  bundleDir: string;
  /** The cell runtime root (compose files, per-customer secrets). */
  cellDir: string;
  run: Runner;
  log: Logger;
  /** The previously serving version, used to tag the rollback image. */
  previousVersion: string | undefined;
}

function composeFile(cellDir: string, slug: string): string {
  return `${cellDir}/customers/${slug}/compose.yml`;
}

function imageTag(name: string, version: string): string {
  return `comdigit/${name}:${version}`;
}

export function buildDockerEffects(ctx: EffectContext): UpdateEffects {
  const { slug, manifest, bundleDir, cellDir, run, log } = ctx;
  const compose = composeFile(cellDir, slug);

  return {
    async backup(): Promise<BackupRef> {
      const id = `pre-update-${slug}-${manifest.version}-${Date.now()}`;
      log.info("update.backup", { slug, id });
      // WAL-G base backup gives the PITR floor; the dump is the fast single-DB restore.
      await run("wal-g", ["backup-push", "/var/lib/postgresql/data"], {
        env: { WALG_SCOPE: slug },
      });
      await run("pg_dump", [
        "--format=custom",
        `--file=${cellDir}/backups/${slug}/${id}.dump`,
        `db_${slug}`,
      ]);
      return { id };
    },

    async loadImages(): Promise<void> {
      for (const image of manifest.images) {
        await loadOne(image);
      }
    },

    async migrate(): Promise<void> {
      log.info("update.migrate", { slug, version: manifest.version });
      // Run the migrator image as the migrator role; migrations are expand-only.
      await run("docker", [
        "compose",
        "-f",
        compose,
        "run",
        "--rm",
        "migrator",
        "pnpm",
        "--filter",
        "db",
        "migrate",
      ]);
    },

    async swapContainer(): Promise<void> {
      log.info("update.swap", { slug, version: manifest.version });
      // Select the just-loaded images by version; compose resolves
      // `${COMDIGIT_IMAGE_VERSION}` in the customer stack. Without this the swap
      // would relaunch the previous (or `:latest`) image (cf. restoreContainer).
      await run("docker", ["compose", "-f", compose, "up", "-d", "--no-deps", "api", "worker"], {
        env: { COMDIGIT_IMAGE_VERSION: manifest.version },
      });
    },

    async healthCheck(): Promise<void> {
      log.info("update.health", { slug });
      // The API's /readyz returns 503 until the DB is reachable (T05).
      await run("docker", [
        "compose",
        "-f",
        compose,
        "exec",
        "-T",
        "api",
        "node",
        "-e",
        "fetch('http://127.0.0.1:3000/readyz').then(r=>{if(!r.ok)process.exit(1)}).catch(()=>process.exit(1))",
      ]);
    },

    async restoreContainer(): Promise<void> {
      const version = ctx.previousVersion ?? "previous";
      log.warn("update.rollback.container", { slug, version });
      await run("docker", ["compose", "-f", compose, "up", "-d", "--no-deps", "api", "worker"], {
        env: { COMDIGIT_IMAGE_VERSION: version },
      });
    },

    async restoreDatabase(ref: BackupRef): Promise<void> {
      log.warn("update.rollback.database", { slug, backup: ref.id });
      await run("pg_restore", [
        "--clean",
        "--if-exists",
        `--dbname=db_${slug}`,
        `${cellDir}/backups/${slug}/${ref.id}.dump`,
      ]);
    },
  };

  async function loadOne(image: Image): Promise<void> {
    const path = `${bundleDir}/${image.bundle.split("/").pop()}`;
    log.info("update.load", { slug, image: image.name, digest: image.digest });
    // `zstd -dc bundle | docker load` — piped through a shell-free two-step:
    // decompress to a tar, then load. The loaded id is checked against the digest.
    const tar = path.replace(/\.zst$/, "");
    await ctx.run("zstd", ["-dfo", tar, path]);
    await ctx.run("docker", ["load", "--input", tar]);
    const { stdout } = await ctx.run("docker", [
      "image",
      "inspect",
      "--format",
      "{{.Id}}",
      imageTag(image.name, manifest.version),
    ]);
    const loaded = stdout.trim();
    if (loaded !== image.digest) {
      throw new Error(
        `image ${image.name} digest mismatch: manifest ${image.digest}, loaded ${loaded}`,
      );
    }
  }
}
