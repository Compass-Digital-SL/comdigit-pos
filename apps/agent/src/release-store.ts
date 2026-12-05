/**
 * Release-store client (ADR-0004). Pulls the per-channel manifest and its
 * detached signature over HTTPS from the R2 bucket, verifies the signature
 * against the embedded public key, and only then parses the manifest.
 *
 * Objects are laid out under the store base URL as:
 *   <base>/<channel>/manifest.json
 *   <base>/<channel>/manifest.json.sig   (raw 64-byte Ed25519 signature)
 *   <base>/<channel>/<bundle key>        (zstd image tarballs, digest-pinned)
 */
import type { KeyObject } from "node:crypto";
import { type Manifest, parseManifest } from "./manifest.js";
import { loadPublicKey, verifyOrThrow } from "./signing.js";

export type Fetcher = typeof fetch;

export interface ReleaseStoreOptions {
  baseUrl: string;
  channel: string;
  /** PEM or base64 public key material, or an already-loaded KeyObject. */
  publicKey: string | KeyObject;
  fetcher?: Fetcher | undefined;
}

function joinUrl(base: string, ...parts: string[]): string {
  const trimmed = base.replace(/\/+$/, "");
  return [trimmed, ...parts.map((p) => p.replace(/^\/+/, ""))].join("/");
}

function toKeyObject(key: string | KeyObject): KeyObject {
  return typeof key === "string" ? loadPublicKey(key) : key;
}

/**
 * Download the channel manifest and verify its signature. Throws `SignatureError`
 * (from `signing.ts`) if verification fails, or `Error` on a network/parse fault.
 * A caller must never proceed to act on the returned manifest after a throw.
 */
export async function fetchVerifiedManifest(opts: ReleaseStoreOptions): Promise<Manifest> {
  const fetcher = opts.fetcher ?? fetch;
  const publicKey = toKeyObject(opts.publicKey);

  const manifestUrl = joinUrl(opts.baseUrl, opts.channel, "manifest.json");
  const sigUrl = `${manifestUrl}.sig`;

  const [manifestRes, sigRes] = await Promise.all([fetcher(manifestUrl), fetcher(sigUrl)]);
  if (!manifestRes.ok) throw new Error(`manifest fetch failed: HTTP ${manifestRes.status}`);
  if (!sigRes.ok) throw new Error(`signature fetch failed: HTTP ${sigRes.status}`);

  const manifestBytes = new Uint8Array(await manifestRes.arrayBuffer());
  const signature = new Uint8Array(await sigRes.arrayBuffer());

  verifyOrThrow(manifestBytes, signature, publicKey);
  return parseManifest(manifestBytes);
}

/** Resolve the absolute URL of a bundle object named in the manifest. */
export function bundleUrl(baseUrl: string, channel: string, bundleKey: string): string {
  // A bundle key may be channel-relative ("bundles/api-0.1.0.tar.zst") or already
  // include the channel; join handles both by normalising slashes.
  return joinUrl(baseUrl, channel, bundleKey);
}
