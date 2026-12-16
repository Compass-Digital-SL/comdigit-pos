/**
 * Licence format and offline Ed25519 verification (T10; ADR-0010).
 *
 * Compass sells a **one-time licence** (no subscriptions). The fleet console
 * (T39) issues a signed licence file per customer instance; the API verifies it
 * **offline** and uses it to decide which modules are available and what the
 * limits are. The signing private key lives offline at Compass — it is never in
 * the repo and never shipped to an instance. Only the public key is embedded
 * (and may be overridden per deployment, so Compass can rotate without a
 * rebuild).
 *
 * Non-negotiables from the ADR, enforced here and by the API:
 *  - **Any tampering is rejected**: the signature must verify over the exact
 *    canonical bytes of the payload.
 *  - **A missing licence falls back to demo mode** (small limits, pos-core only)
 *    — the shop can still be set up and sell.
 *  - **Selling is never blocked** by the licence: an expired *service period*
 *    only raises `support_expired`; it never disables selling, sync or export.
 *
 * Only Node's built-in `crypto` is used — no third-party crypto dependency
 * (mirrors apps/agent/src/signing.ts, which does the same for release manifests).
 */

import {
  createPrivateKey,
  createPublicKey,
  sign as cryptoSign,
  verify as cryptoVerify,
  type KeyObject,
} from "node:crypto";
import { ReleaseChannel } from "@comdigit/contracts";
import { z } from "zod";
import { ALWAYS_ON_MODULE_IDS, isKnownModule, resolveDependencies } from "./module-registry.js";

/**
 * The embedded Ed25519 public key (raw 32-byte, base64url). This is a **dev
 * placeholder** generated for the scaffold; a real deployment replaces it with
 * Compass's offline-generated public key (procedure: developer manual 06), or
 * pins its own via the API's `LICENCE_PUBLIC_KEY` config. The matching private
 * key is NOT in the repo.
 */
export const COMPASS_LICENCE_PUBLIC_KEY = "u9DHFUpJHLdUZY7-f7Ssfqop7RTqnLdnlkVxA3mOV70";

/** Release/update channel eligibility (ADR-0015); defined once in contracts. */
export const LicenceChannel = ReleaseChannel;
export type LicenceChannel = ReleaseChannel;

/**
 * Limits. A `null` value means **unlimited**. `terminals` counts desktop and
 * phone terminals together (ADR-0010: "phones count as terminals").
 */
export const LicenceLimits = z.object({
  locations: z.number().int().nonnegative().nullable(),
  terminals: z.number().int().nonnegative().nullable(),
  users: z.number().int().nonnegative().nullable(),
});
export type LicenceLimits = z.infer<typeof LicenceLimits>;

/** The signed body of a licence. The signature is computed over its canonical JSON. */
export const LicencePayload = z.object({
  /** Licence/payload format version. */
  version: z.literal(1).default(1),
  customerId: z.string().min(1),
  instanceId: z.string().min(1),
  /** The licensed module ids (licensable modules only; always-on is implicit). */
  modules: z.array(z.string()),
  limits: LicenceLimits,
  channel: LicenceChannel,
  /** When the licence was issued (ISO 8601). */
  issuedAt: z.string(),
  /** Support/service period end: purchase + 3 months, extended by renewals (ISO 8601). */
  serviceUntil: z.string(),
  /** Compass-hosted only: hosting-fee paid-until (ISO 8601), or null. */
  hostingUntil: z.string().nullable().default(null),
  /** Hard expiry of the licence document itself (ISO 8601). */
  expiresAt: z.string(),
});
export type LicencePayload = z.infer<typeof LicencePayload>;

/** A licence file: the payload plus a detached Ed25519 signature (base64url). */
export const SignedLicence = z.object({
  payload: LicencePayload,
  /** Ed25519 signature over {@link canonicalPayloadBytes}(payload), base64url. */
  signature: z.string().min(1),
});
export type SignedLicence = z.infer<typeof SignedLicence>;

/** Deterministic JSON: object keys sorted recursively, so signing is stable. */
function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value) ?? "null";
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj)
    .sort()
    .map((k) => `${JSON.stringify(k)}:${stableStringify(obj[k])}`)
    .join(",")}}`;
}

/** The exact bytes the signature is computed over (parse → canonicalise, so the schema fills defaults). */
export function canonicalPayloadBytes(payload: LicencePayload): Buffer {
  const normalised = LicencePayload.parse(payload);
  return Buffer.from(stableStringify(normalised), "utf8");
}

/** Load an Ed25519 public key from PEM (SPKI) or a raw 32-byte base64/base64url key. */
export function loadLicencePublicKey(
  material: string | Buffer = COMPASS_LICENCE_PUBLIC_KEY,
): KeyObject {
  const text = typeof material === "string" ? material.trim() : material.toString("utf8").trim();
  if (text.includes("BEGIN PUBLIC KEY")) {
    const key = createPublicKey({ key: text, format: "pem" });
    assertEd25519(key);
    return key;
  }
  const raw = Buffer.from(text, "base64");
  if (raw.length !== 32) {
    throw new Error(
      `Ed25519 public key must be a PEM SPKI block or a 32-byte base64 key (got ${raw.length} bytes)`,
    );
  }
  const der = Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), raw]);
  const key = createPublicKey({ key: der, format: "der", type: "spki" });
  assertEd25519(key);
  return key;
}

function assertEd25519(key: KeyObject): void {
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Error(`expected an ed25519 public key, got ${key.asymmetricKeyType ?? "unknown"}`);
  }
}

export interface VerifyResult {
  valid: boolean;
  /** The verified payload, or undefined when invalid. */
  payload?: LicencePayload;
  /** Why verification failed (for logs; never leak to clients verbatim). */
  reason?: string;
}

/**
 * Verify a signed licence against a public key (embedded by default). Returns
 * `{ valid: false }` for any defect — malformed document, wrong signature
 * length, tampered payload, bad key — never throwing on bad input, so a caller
 * must treat `valid: false` as "reject". A single changed byte in the payload
 * makes the signature fail (acceptance: "a tampered licence is rejected").
 */
export function verifyLicence(
  signed: unknown,
  publicKey: string | Buffer | KeyObject = COMPASS_LICENCE_PUBLIC_KEY,
): VerifyResult {
  const parsed = SignedLicence.safeParse(signed);
  if (!parsed.success) return { valid: false, reason: "malformed licence document" };

  let signature: Buffer;
  try {
    signature = Buffer.from(parsed.data.signature, "base64url");
  } catch {
    return { valid: false, reason: "malformed signature" };
  }
  if (signature.length !== 64) return { valid: false, reason: "signature must be 64 bytes" };

  let key: KeyObject;
  try {
    key =
      publicKey instanceof Object && "asymmetricKeyType" in publicKey
        ? (publicKey as KeyObject)
        : loadLicencePublicKey(publicKey as string | Buffer);
  } catch (err) {
    return { valid: false, reason: `bad public key: ${(err as Error).message}` };
  }

  try {
    const bytes = canonicalPayloadBytes(parsed.data.payload);
    const ok = cryptoVerify(null, bytes, key, signature);
    return ok
      ? { valid: true, payload: parsed.data.payload }
      : { valid: false, reason: "signature did not verify" };
  } catch {
    return { valid: false, reason: "verification error" };
  }
}

/**
 * Sign a licence payload with an Ed25519 private key (offline, at Compass). The
 * private key is loaded from a PEM string (PKCS#8) or a KeyObject — it is never
 * embedded. Used by the `licence sign` CLI (scripts/licence-sign.mjs) and the
 * fleet console (T39). The returned document is what gets installed.
 */
export function signLicence(
  payloadInput: LicencePayload,
  privateKey: string | Buffer | KeyObject,
): SignedLicence {
  const payload = LicencePayload.parse(payloadInput);
  const key =
    typeof privateKey === "object" && "asymmetricKeyType" in privateKey
      ? (privateKey as KeyObject)
      : createPrivateKey({ key: privateKey as string | Buffer });
  if (key.asymmetricKeyType !== "ed25519") {
    throw new Error(`expected an ed25519 private key, got ${key.asymmetricKeyType ?? "unknown"}`);
  }
  const signature = cryptoSign(null, canonicalPayloadBytes(payload), key);
  return { payload, signature: signature.toString("base64url") };
}

// --- Demo mode -------------------------------------------------------------

/** The far-future horizon used for demo service/expiry (so demo mode never "expires"). */
const DEMO_HORIZON = "2099-12-31T23:59:59.000Z";

/**
 * The effective licence used when no licence is installed (acceptance: "a
 * missing licence → demo mode limits"). Small limits, pos-core only; the always-
 * on spine is implicit. Never expires, so demo setups can sell.
 */
export const DEMO_LICENCE: LicencePayload = LicencePayload.parse({
  customerId: "demo",
  instanceId: "demo",
  modules: ["pos-core"],
  limits: { locations: 1, terminals: 2, users: 3 },
  channel: "stable",
  issuedAt: "1970-01-01T00:00:00.000Z",
  serviceUntil: DEMO_HORIZON,
  hostingUntil: null,
  expiresAt: DEMO_HORIZON,
});

export type ServiceStatus = "ok" | "support_expired";

/** The service-period status at `now`. Expiry only flags; it never blocks selling. */
export function serviceStatusOf(payload: LicencePayload, now: Date = new Date()): ServiceStatus {
  return now.getTime() > new Date(payload.serviceUntil).getTime() ? "support_expired" : "ok";
}

/** The effective licence in force: an installed payload, or demo mode when none. */
export interface EffectiveLicence {
  source: "licence" | "demo";
  payload: LicencePayload;
  serviceStatus: ServiceStatus;
}

/**
 * Resolve the effective licence from an installed payload (or null → demo). The
 * caller is responsible for having verified the signature before storing it;
 * this works on the already-trusted payload.
 */
export function resolveEffectiveLicence(
  installed: LicencePayload | null | undefined,
  now: Date = new Date(),
): EffectiveLicence {
  const payload = installed ?? DEMO_LICENCE;
  return {
    source: installed ? "licence" : "demo",
    payload,
    serviceStatus: serviceStatusOf(payload, now),
  };
}

/**
 * Is `moduleId` licensed under this payload? The always-on spine is always
 * available; a licensable module must be listed. Unknown ids are not licensed.
 */
export function isModuleLicensed(payload: LicencePayload, moduleId: string): boolean {
  if (!isKnownModule(moduleId)) return false;
  if (ALWAYS_ON_MODULE_IDS.includes(moduleId)) return true;
  return payload.modules.includes(moduleId);
}

/**
 * The set of licensable module ids that may be enabled under this payload: the
 * listed modules, expanded to include their dependencies (a licence that grants
 * `customer-credit` implies `customers`). Unknown ids in the licence are
 * dropped. The result excludes always-on modules (they are not licensable).
 */
export function licensedModuleIds(payload: LicencePayload): string[] {
  const known = payload.modules.filter(isKnownModule);
  const closure = resolveDependencies(known);
  return closure.filter((id) => !ALWAYS_ON_MODULE_IDS.includes(id));
}

/** Is a count within a limit? `null` limit = unlimited. */
export function withinLimit(count: number, limit: number | null): boolean {
  return limit === null || count <= limit;
}
