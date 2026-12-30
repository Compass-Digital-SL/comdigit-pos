/**
 * Offline cashier-PIN hashing (T21, ADR-0009).
 *
 * The PIN is verified **offline** on the terminal against a per-device salted
 * hash with a device-specific pepper, so a stolen database alone cannot be
 * brute-forced off-device at full speed. ADR-0009 allows PBKDF2 **or** argon2id;
 * R1 ships PBKDF2-HMAC-SHA-256 via WebCrypto (`crypto.subtle`), which runs
 * identically in Node, the Tauri WebView and the PWA with **no native
 * dependency**. The KDF is isolated here so a T21b follow-up can swap in
 * argon2id (WASM) behind the same `PinHash` record without touching callers.
 *
 * A PIN is never a credential on its own: it only unlocks a cashier session on
 * an already-enrolled device (ADR-0009). The device pepper is stored in the
 * platform key store (Tauri) / a non-synced local key (PWA), never synced.
 */

/** Algorithm tag persisted with each hash, so we can migrate KDFs later. */
export type PinKdf = "pbkdf2-sha256" | "argon2id";

/** Current PBKDF2 cost. High enough to slow a 4–6 digit brute force materially. */
export const DEFAULT_PBKDF2_ITERATIONS = 210_000;

/**
 * Argon2id cost (T21b, ADR-0009). Memory-hard, so a stolen DB is far slower to
 * brute-force off-device than PBKDF2, while staying affordable on the reference
 * Celeron terminal. Follows the OWASP argon2id low-memory profile.
 */
export const DEFAULT_ARGON2_MEMORY_KIB = 19_456; // ~19 MiB
export const DEFAULT_ARGON2_ITERATIONS = 2;
export const DEFAULT_ARGON2_PARALLELISM = 1;

/** A stored PIN verifier. Contains no plaintext and is safe to persist locally. */
export interface PinHash {
  readonly kdf: PinKdf;
  /** PBKDF2 iteration count, or the argon2id time cost (iterations). */
  readonly iterations: number;
  /** base64url, per-user random salt. */
  readonly salt: string;
  /** base64url derived key. */
  readonly hash: string;
  /** argon2id memory cost in KiB (argon2id only). */
  readonly memoryKiB?: number;
  /** argon2id parallelism lanes (argon2id only). */
  readonly parallelism?: number;
}

function subtle(): SubtleCrypto {
  const c = globalThis.crypto;
  if (!c?.subtle) {
    throw new Error("WebCrypto (crypto.subtle) is unavailable in this runtime.");
  }
  return c.subtle;
}

function toBase64Url(bytes: Uint8Array): string {
  let binary = "";
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(s: string): Uint8Array {
  const b64 = s.replace(/-/g, "+").replace(/_/g, "/");
  const pad = b64.length % 4 === 0 ? "" : "=".repeat(4 - (b64.length % 4));
  const binary = atob(b64 + pad);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

function randomSalt(bytes = 16): Uint8Array {
  const out = new Uint8Array(bytes);
  globalThis.crypto.getRandomValues(out);
  return out;
}

/** The input key material = PIN bytes ⊕-separated from the device pepper. */
function inputKeyMaterial(pin: string, pepper: string): Uint8Array {
  return new TextEncoder().encode(`${pepper}\u0000${pin}`);
}

async function pbkdf2(
  pin: string,
  pepper: string,
  salt: Uint8Array,
  iterations: number,
): Promise<Uint8Array> {
  const s = subtle();
  const ikm = inputKeyMaterial(pin, pepper);
  // Copy into a fresh ArrayBuffer-backed view to satisfy BufferSource typing.
  const key = await s.importKey("raw", ikm as unknown as ArrayBuffer, "PBKDF2", false, [
    "deriveBits",
  ]);
  const bits = await s.deriveBits(
    { name: "PBKDF2", hash: "SHA-256", salt: salt as unknown as ArrayBuffer, iterations },
    key,
    256,
  );
  return new Uint8Array(bits);
}

/** Derive a fresh {@link PinHash} for a new or changed PIN. */
export async function hashPin(
  pin: string,
  pepper: string,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS,
): Promise<PinHash> {
  assertPinShape(pin);
  const salt = randomSalt();
  const hash = await pbkdf2(pin, pepper, salt, iterations);
  return {
    kdf: "pbkdf2-sha256",
    iterations,
    salt: toBase64Url(salt),
    hash: toBase64Url(hash),
  };
}

/**
 * argon2id via `hash-wasm`, imported lazily so the PBKDF2 path (and Node tests)
 * never load the WASM module. Returns the raw derived key.
 */
async function argon2idDerive(
  pin: string,
  pepper: string,
  salt: Uint8Array,
  iterations: number,
  memoryKiB: number,
  parallelism: number,
): Promise<Uint8Array> {
  const { argon2id } = await import("hash-wasm");
  const out = await argon2id({
    password: inputKeyMaterial(pin, pepper),
    salt,
    iterations,
    memorySize: memoryKiB,
    parallelism,
    hashLength: 32,
    outputType: "binary",
  });
  return out as Uint8Array;
}

/**
 * Derive a fresh argon2id {@link PinHash}. Drop-in alternative to
 * {@link hashPin}; both verify through {@link verifyPin}, which dispatches on
 * the stored `kdf` tag (ADR-0009 allows either KDF).
 */
export async function hashPinArgon2id(
  pin: string,
  pepper: string,
  params: {
    iterations?: number;
    memoryKiB?: number;
    parallelism?: number;
  } = {},
): Promise<PinHash> {
  assertPinShape(pin);
  const iterations = params.iterations ?? DEFAULT_ARGON2_ITERATIONS;
  const memoryKiB = params.memoryKiB ?? DEFAULT_ARGON2_MEMORY_KIB;
  const parallelism = params.parallelism ?? DEFAULT_ARGON2_PARALLELISM;
  const salt = randomSalt();
  const hash = await argon2idDerive(pin, pepper, salt, iterations, memoryKiB, parallelism);
  return {
    kdf: "argon2id",
    iterations,
    memoryKiB,
    parallelism,
    salt: toBase64Url(salt),
    hash: toBase64Url(hash),
  };
}

/** Constant-time comparison of two byte arrays. */
function timingSafeEqual(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= (a[i] ?? 0) ^ (b[i] ?? 0);
  return diff === 0;
}

/** Verify a PIN against a stored hash. Constant-time in the comparison. */
export async function verifyPin(pin: string, pepper: string, stored: PinHash): Promise<boolean> {
  const salt = fromBase64Url(stored.salt);
  const expected = fromBase64Url(stored.hash);
  let actual: Uint8Array;
  switch (stored.kdf) {
    case "pbkdf2-sha256":
      actual = await pbkdf2(pin, pepper, salt, stored.iterations);
      break;
    case "argon2id":
      actual = await argon2idDerive(
        pin,
        pepper,
        salt,
        stored.iterations,
        stored.memoryKiB ?? DEFAULT_ARGON2_MEMORY_KIB,
        stored.parallelism ?? DEFAULT_ARGON2_PARALLELISM,
      );
      break;
    default:
      throw new Error(`Unsupported PIN KDF ${JSON.stringify(stored.kdf)}.`);
  }
  return timingSafeEqual(actual, expected);
}

export class InvalidPinShapeError extends Error {
  constructor(reason: string) {
    super(`Invalid PIN: ${reason}`);
    this.name = "InvalidPinShapeError";
  }
}

/** PINs are 4–6 digits (ADR-0009). */
export function assertPinShape(pin: string): void {
  if (!/^\d{4,6}$/.test(pin)) {
    throw new InvalidPinShapeError("must be 4 to 6 digits");
  }
}
