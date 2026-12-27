import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";

/**
 * Device credential primitives for the sync protocol (T20, sync-protocol §2).
 *
 * Secrets are never stored in the clear: pairing codes and refresh tokens are
 * kept as SHA-256 hashes (lookup/compare only), and the 15-minute access token
 * is a compact HMAC-signed, self-describing token — stateless, so it needs no
 * storage and is verified from the server secret alone. Rotation simply mints a
 * fresh refresh token and overwrites the stored hash, which invalidates the
 * previous one (acceptance criterion). No IO here; all pure and deterministic.
 */

/** Access token lifetime: 15 minutes (sync-protocol §2.2). */
export const ACCESS_TOKEN_TTL_MS = 15 * 60 * 1000;
/** Refresh token lifetime: 90 days (sync-protocol §2.2). */
export const REFRESH_TOKEN_TTL_MS = 90 * 24 * 60 * 60 * 1000;
/** Pairing code lifetime: 10 minutes (sync-protocol §2.1). */
export const PAIRING_CODE_TTL_MS = 10 * 60 * 1000;

/** SHA-256 hex digest — the at-rest form of pairing codes and refresh tokens. */
export function sha256Hex(value: string): string {
  return createHash("sha256").update(value).digest("hex");
}

// Crockford-ish alphabet: no 0/O/1/I to keep hand-typed pairing codes unambiguous.
const PAIRING_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789"; // 32 symbols
const PAIRING_CODE_LENGTH = 8;

/** A fresh 8-char pairing code (sync-protocol §2.1). Unambiguous uppercase set. */
export function newPairingCode(): string {
  const bytes = randomBytes(PAIRING_CODE_LENGTH);
  let out = "";
  for (const byte of bytes) {
    out += PAIRING_ALPHABET[byte % PAIRING_ALPHABET.length];
  }
  return out;
}

/** A fresh opaque refresh token (256 bits, URL-safe). Stored only as a hash. */
export function newRefreshToken(): string {
  return randomBytes(32).toString("base64url");
}

/** The signed claims carried inside a device access token. */
export interface AccessTokenClaims {
  tenantId: string;
  terminalId: string;
  locationId: string;
  protocol: number;
  /** Expiry, epoch milliseconds. */
  exp: number;
}

function accessKey(secret: string): string {
  // Namespaced so a device access token can never be confused with any other
  // HMAC the server computes from the same secret.
  return `sync-access-token:${secret}`;
}

function encodeClaims(claims: AccessTokenClaims): string {
  return Buffer.from(JSON.stringify(claims), "utf8").toString("base64url");
}

/** Mint a compact `base64url(claims).base64url(hmac)` access token. */
export function signAccessToken(claims: AccessTokenClaims, secret: string): string {
  const body = encodeClaims(claims);
  const sig = createHmac("sha256", accessKey(secret)).update(body).digest("base64url");
  return `${body}.${sig}`;
}

/**
 * Verify an access token and return its claims, or `null` when the signature is
 * wrong, the token is malformed, or it has expired. Constant-time signature
 * compare.
 */
export function verifyAccessToken(
  token: string,
  secret: string,
  nowMs: number = Date.now(),
): AccessTokenClaims | null {
  const dot = token.indexOf(".");
  if (dot <= 0 || dot >= token.length - 1) return null;
  const body = token.slice(0, dot);
  const sig = token.slice(dot + 1);
  const expected = createHmac("sha256", accessKey(secret)).update(body).digest("base64url");
  const sigBuf = Buffer.from(sig);
  const expBuf = Buffer.from(expected);
  if (sigBuf.length !== expBuf.length || !timingSafeEqual(sigBuf, expBuf)) return null;
  let claims: AccessTokenClaims;
  try {
    claims = JSON.parse(Buffer.from(body, "base64url").toString("utf8")) as AccessTokenClaims;
  } catch {
    return null;
  }
  if (
    typeof claims.exp !== "number" ||
    typeof claims.tenantId !== "string" ||
    typeof claims.terminalId !== "string" ||
    claims.exp <= nowMs
  ) {
    return null;
  }
  return claims;
}
