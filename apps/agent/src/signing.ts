/**
 * Ed25519 release signing verification (ADR-0004, ADR-0015).
 *
 * The agent embeds the channel's public key and refuses any manifest whose
 * detached signature does not verify against the *exact* bytes it downloaded.
 * The private keys live offline (production channels) or as a lower-trust
 * staging secret (staging channel only); neither is ever shipped to an agent.
 *
 * Only Node's built-in `crypto` is used — no third-party crypto dependency.
 */
import { createPublicKey, verify as cryptoVerify, type KeyObject } from "node:crypto";

/**
 * Load an Ed25519 public key from a PEM string (SPKI) or a raw/base64 32-byte key.
 * Throws if the material is not a usable Ed25519 public key.
 */
export function loadPublicKey(material: string | Buffer): KeyObject {
  const text = typeof material === "string" ? material.trim() : material.toString("utf8").trim();

  if (text.includes("BEGIN PUBLIC KEY")) {
    const key = createPublicKey({ key: text, format: "pem" });
    assertEd25519(key);
    return key;
  }

  // Raw 32-byte Ed25519 public key, base64 or base64url encoded.
  const raw = Buffer.from(text, "base64");
  if (raw.length !== 32) {
    throw new Error(
      `Ed25519 public key must be a PEM SPKI block or a 32-byte base64 key (got ${raw.length} bytes)`,
    );
  }
  // Wrap the raw key in the fixed SPKI prefix for Ed25519 so Node can import it.
  const spkiPrefix = Buffer.from("302a300506032b6570032100", "hex");
  const der = Buffer.concat([spkiPrefix, raw]);
  const key = createPublicKey({ key: der, format: "der", type: "spki" });
  assertEd25519(key);
  return key;
}

function assertEd25519(key: KeyObject): void {
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Error(`expected an ed25519 public key, got ${key.asymmetricKeyType ?? "unknown"}`);
  }
}

/**
 * Verify a detached Ed25519 signature over `manifestBytes`.
 *
 * Returns `true` only when the signature is valid for these exact bytes and
 * this key. Any malformed input (empty signature, wrong length, bad key)
 * returns `false` rather than throwing — a verification failure is a verification
 * failure however it arises, and the caller must treat `false` as "refuse".
 */
export function verifyManifestSignature(
  manifestBytes: Uint8Array,
  signature: Uint8Array,
  publicKey: KeyObject,
): boolean {
  // An Ed25519 signature is always 64 bytes; reject anything else outright.
  if (signature.length !== 64) return false;
  if (manifestBytes.length === 0) return false;
  try {
    // `null` algorithm selects the key's own scheme (Ed25519) for one-shot verify.
    return cryptoVerify(null, Buffer.from(manifestBytes), publicKey, Buffer.from(signature));
  } catch {
    return false;
  }
}

/**
 * The agent's trust gate: verify the signature, and only then return the raw
 * bytes for parsing. Throws `SignatureError` when verification fails, so a
 * caller can never accidentally proceed with unverified bytes.
 */
export class SignatureError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "SignatureError";
  }
}

export function verifyOrThrow(
  manifestBytes: Uint8Array,
  signature: Uint8Array,
  publicKey: KeyObject,
): void {
  if (!verifyManifestSignature(manifestBytes, signature, publicKey)) {
    throw new SignatureError("release manifest signature did not verify — refusing to update");
  }
}
