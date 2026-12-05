import { sign as cryptoSign, generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  loadPublicKey,
  SignatureError,
  verifyManifestSignature,
  verifyOrThrow,
} from "./signing.js";

function keypair() {
  return generateKeyPairSync("ed25519");
}

function signBytes(privateKey: ReturnType<typeof keypair>["privateKey"], data: Uint8Array) {
  return new Uint8Array(cryptoSign(null, Buffer.from(data), privateKey));
}

describe("verifyManifestSignature", () => {
  const data = new TextEncoder().encode('{"channel":"staging","version":"0.1.0"}');

  it("accepts a valid signature over the exact bytes", () => {
    const { publicKey, privateKey } = keypair();
    const sig = signBytes(privateKey, data);
    expect(verifyManifestSignature(data, sig, publicKey)).toBe(true);
  });

  it("rejects a tampered manifest", () => {
    const { publicKey, privateKey } = keypair();
    const sig = signBytes(privateKey, data);
    const tampered = new TextEncoder().encode('{"channel":"staging","version":"9.9.9"}');
    expect(verifyManifestSignature(tampered, sig, publicKey)).toBe(false);
  });

  it("rejects a signature from a different key", () => {
    const { privateKey } = keypair();
    const { publicKey: otherPublic } = keypair();
    const sig = signBytes(privateKey, data);
    expect(verifyManifestSignature(data, sig, otherPublic)).toBe(false);
  });

  it("rejects a signature of the wrong length (not 64 bytes)", () => {
    const { publicKey } = keypair();
    expect(verifyManifestSignature(data, new Uint8Array(10), publicKey)).toBe(false);
  });

  it("rejects empty manifest bytes", () => {
    const { publicKey, privateKey } = keypair();
    const sig = signBytes(privateKey, data);
    expect(verifyManifestSignature(new Uint8Array(0), sig, publicKey)).toBe(false);
  });
});

describe("verifyOrThrow", () => {
  it("throws SignatureError on a bad signature", () => {
    const { publicKey } = keypair();
    const data = new TextEncoder().encode("hello");
    expect(() => verifyOrThrow(data, new Uint8Array(64), publicKey)).toThrow(SignatureError);
  });
});

describe("loadPublicKey", () => {
  it("loads a PEM SPKI public key", () => {
    const { publicKey } = keypair();
    const pem = publicKey.export({ type: "spki", format: "pem" }).toString();
    const loaded = loadPublicKey(pem);
    expect(loaded.asymmetricKeyType).toBe("ed25519");
  });

  it("loads a raw 32-byte base64 public key", () => {
    const { publicKey } = keypair();
    const der = publicKey.export({ type: "spki", format: "der" });
    // The last 32 bytes of the SPKI DER are the raw Ed25519 public key.
    const raw = der.subarray(der.length - 32);
    const loaded = loadPublicKey(raw.toString("base64"));
    expect(loaded.asymmetricKeyType).toBe("ed25519");
  });

  it("rejects a key of the wrong size", () => {
    expect(() => loadPublicKey(Buffer.from([1, 2, 3]).toString("base64"))).toThrow();
  });

  it("round-trips: a raw-loaded key verifies a signature from its private half", () => {
    const { publicKey, privateKey } = keypair();
    const der = publicKey.export({ type: "spki", format: "der" });
    const raw = der.subarray(der.length - 32);
    const loaded = loadPublicKey(raw.toString("base64"));
    const data = new TextEncoder().encode("payload");
    const sig = signBytes(privateKey, data);
    expect(verifyManifestSignature(data, sig, loaded)).toBe(true);
  });
});
