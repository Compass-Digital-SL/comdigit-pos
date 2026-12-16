/**
 * Release manifest schema (ADR-0004, ADR-0015).
 *
 * The release store (Cloudflare R2) holds, per channel, a `manifest.json` and a
 * detached Ed25519 signature `manifest.json.sig`. The manifest pins every image
 * by digest and names the compressed bundle tarball that carries it. The agent
 * verifies the signature over the raw manifest bytes *before* this parse runs
 * (see `signing.ts`): parsing untrusted JSON is itself the smallest possible
 * attack surface, but we never act on a manifest whose signature did not verify.
 */
import { z } from "zod";

/**
 * The four release channels (ADR-0015). Staging updates on every merge.
 * Runtime copy of `ReleaseChannel` in `@comdigit/contracts`; `manifest.test.ts`
 * fails if they drift.
 */
export const ChannelSchema = z.enum(["staging", "beta", "stable", "security-only"]);
export type Channel = z.infer<typeof ChannelSchema>;

/** A single container image, pinned by digest, carried in a bundle tarball. */
export const ImageSchema = z.object({
  /** Logical image name: `api`, `worker`, `admin`. */
  name: z.string().min(1),
  /** `sha256:…` content digest; the agent refuses a loaded image whose id differs. */
  digest: z.string().regex(/^sha256:[0-9a-f]{64}$/, "digest must be sha256:<64 hex>"),
  /** R2 object key of the zstd-compressed `docker save` tarball. */
  bundle: z.string().min(1),
  /** Tarball size in bytes (sanity/billing; not a trust boundary). */
  size: z.number().int().nonnegative(),
});
export type Image = z.infer<typeof ImageSchema>;

export const ManifestSchema = z.object({
  /** Manifest schema version; bump on a breaking shape change. */
  schema: z.literal(1),
  channel: ChannelSchema,
  /** Platform semver this release publishes (release-please, ADR-0015). */
  version: z.string().regex(/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/, "must be semver"),
  releasedAt: z.iso.datetime(),
  /**
   * Channel freeze (ADR-0004): when true the agent stops at its current version
   * and applies nothing, even a newer signed manifest. The fleet console sets it
   * to halt a bad release across every instance at once.
   */
  frozen: z.boolean().default(false),
  images: z.array(ImageSchema).min(1),
  migrations: z.object({
    /** Version migrations expand from; informational for the operator/runbook. */
    from: z.string(),
    /**
     * ADR-0015: migrations are expand/contract only, so a rollback to the
     * previous image is always safe. A release that is not expand-only must not
     * be auto-applied; the agent refuses it.
     */
    expandOnly: z.literal(true),
  }),
});
export type Manifest = z.infer<typeof ManifestSchema>;

/** Parse (and validate) raw manifest bytes. Throws `ZodError` on a bad shape. */
export function parseManifest(bytes: Uint8Array | string): Manifest {
  const text = typeof bytes === "string" ? bytes : Buffer.from(bytes).toString("utf8");
  return ManifestSchema.parse(JSON.parse(text));
}
