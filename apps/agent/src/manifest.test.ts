import { ReleaseChannel } from "@comdigit/contracts";
import { describe, expect, it } from "vitest";
import { ChannelSchema, parseManifest } from "./manifest.js";

// The agent keeps a runtime copy of the channel enum (its image ships without
// workspace packages); this keeps it equal to the contracts source of truth.
it("channel enum matches @comdigit/contracts ReleaseChannel", () => {
  expect(ChannelSchema.options).toEqual(ReleaseChannel.options);
});

const valid = {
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
      size: 12345,
    },
  ],
  migrations: { from: "0.0.0", expandOnly: true },
};

describe("parseManifest", () => {
  it("parses a valid manifest", () => {
    const m = parseManifest(JSON.stringify(valid));
    expect(m.channel).toBe("staging");
    expect(m.version).toBe("0.1.0");
    expect(m.images).toHaveLength(1);
  });

  it("defaults frozen to false when omitted", () => {
    const { frozen, ...rest } = valid;
    void frozen;
    const m = parseManifest(JSON.stringify(rest));
    expect(m.frozen).toBe(false);
  });

  it("rejects a non-sha256 digest", () => {
    const bad = { ...valid, images: [{ ...valid.images[0], digest: "deadbeef" }] };
    expect(() => parseManifest(JSON.stringify(bad))).toThrow();
  });

  it("rejects a non-semver version", () => {
    expect(() => parseManifest(JSON.stringify({ ...valid, version: "v1" }))).toThrow();
  });

  it("rejects a manifest that is not expand-only", () => {
    const bad = { ...valid, migrations: { from: "0.0.0", expandOnly: false } };
    expect(() => parseManifest(JSON.stringify(bad))).toThrow();
  });

  it("rejects an unknown channel", () => {
    expect(() => parseManifest(JSON.stringify({ ...valid, channel: "prod" }))).toThrow();
  });

  it("rejects a manifest with no images", () => {
    expect(() => parseManifest(JSON.stringify({ ...valid, images: [] }))).toThrow();
  });
});
