import { sign as cryptoSign, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import { bundleUrl, fetchVerifiedManifest } from "./release-store.js";
import { SignatureError } from "./signing.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const publicPem = publicKey.export({ type: "spki", format: "pem" }).toString();

const manifest = {
  schema: 1,
  channel: "staging",
  version: "0.1.0",
  releasedAt: "2026-12-05T00:00:00Z",
  frozen: false,
  images: [
    {
      name: "api",
      digest: `sha256:${"a".repeat(64)}`,
      bundle: "bundles/api-0.1.0.tar.zst",
      size: 1,
    },
  ],
  migrations: { from: "0.0.0", expandOnly: true },
};
const manifestBytes = Buffer.from(JSON.stringify(manifest));
const goodSig = cryptoSign(null, manifestBytes, privateKey);

/** Build a fetcher returning the given bodies keyed by URL suffix. */
function fakeFetcher(bodies: { manifest: Buffer | null; sig: Buffer | null }): typeof fetch {
  return (async (input: string | URL | Request) => {
    const url = String(input);
    const body = url.endsWith(".sig") ? bodies.sig : bodies.manifest;
    if (!body) return new Response(null, { status: 404 });
    return new Response(body, { status: 200 });
  }) as typeof fetch;
}

describe("fetchVerifiedManifest", () => {
  const base = { baseUrl: "https://r2.example/releases", channel: "staging", publicKey: publicPem };

  it("returns the manifest when the signature verifies", async () => {
    const m = await fetchVerifiedManifest({
      ...base,
      fetcher: fakeFetcher({ manifest: manifestBytes, sig: goodSig }),
    });
    expect(m.version).toBe("0.1.0");
  });

  it("throws SignatureError on a tampered manifest", async () => {
    const tampered = Buffer.from(JSON.stringify({ ...manifest, version: "9.9.9" }));
    await expect(
      fetchVerifiedManifest({
        ...base,
        fetcher: fakeFetcher({ manifest: tampered, sig: goodSig }),
      }),
    ).rejects.toBeInstanceOf(SignatureError);
  });

  it("throws when the manifest object is missing", async () => {
    await expect(
      fetchVerifiedManifest({ ...base, fetcher: fakeFetcher({ manifest: null, sig: goodSig }) }),
    ).rejects.toThrow(/HTTP 404/);
  });
});

describe("bundleUrl", () => {
  it("joins the base, channel and bundle key without double slashes", () => {
    expect(bundleUrl("https://r2.example/releases/", "staging", "bundles/api.tar.zst")).toBe(
      "https://r2.example/releases/staging/bundles/api.tar.zst",
    );
  });
});
