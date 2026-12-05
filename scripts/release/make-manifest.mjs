#!/usr/bin/env node
/**
 * Emit a release manifest.json (matches apps/agent/src/manifest.ts schema).
 *
 * Usage:
 *   node scripts/release/make-manifest.mjs <version> <channel> <images.json> [fromVersion]
 *
 * <images.json> is a JSON array of { name, digest, bundle, size } for the built
 * bundles. The manifest is printed to stdout; the caller signs the exact bytes
 * with the channel's Ed25519 private key (never stored in CI for production
 * channels; staging uses a dedicated lower-trust key). ADR-0004 / ADR-0015.
 */
import { readFileSync } from "node:fs";

const [, , version, channel, imagesPath, fromVersion = "0.0.0"] = process.argv;

if (!version || !channel || !imagesPath) {
  process.stderr.write(
    "usage: make-manifest.mjs <version> <channel> <images.json> [fromVersion]\n",
  );
  process.exit(2);
}

const images = JSON.parse(readFileSync(imagesPath, "utf8"));
if (!Array.isArray(images) || images.length === 0) {
  process.stderr.write("images.json must be a non-empty array\n");
  process.exit(2);
}

const manifest = {
  schema: 1,
  channel,
  version,
  releasedAt: new Date().toISOString(),
  frozen: false,
  images: images.map((i) => ({
    name: i.name,
    digest: i.digest,
    bundle: i.bundle,
    size: i.size,
  })),
  migrations: { from: fromVersion, expandOnly: true },
};

// Stable key order; the signature is over these exact bytes.
process.stdout.write(`${JSON.stringify(manifest)}\n`);
