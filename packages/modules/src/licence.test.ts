import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it } from "vitest";
import {
  COMPASS_LICENCE_PUBLIC_KEY,
  DEMO_LICENCE,
  isModuleLicensed,
  type LicencePayload,
  licensedModuleIds,
  resolveEffectiveLicence,
  serviceStatusOf,
  signLicence,
  verifyLicence,
  withinLimit,
} from "./licence.js";

const { publicKey, privateKey } = generateKeyPairSync("ed25519");
const pubRaw = publicKey
  .export({ format: "der", type: "spki" })
  .subarray(-32)
  .toString("base64url");

function samplePayload(overrides: Partial<LicencePayload> = {}): LicencePayload {
  return {
    version: 1,
    customerId: "cust-1",
    instanceId: "inst-1",
    modules: ["pos-core", "customers", "loyalty"],
    limits: { locations: 2, terminals: 5, users: 10 },
    channel: "stable",
    issuedAt: "2026-01-01T00:00:00.000Z",
    serviceUntil: "2026-04-01T00:00:00.000Z",
    hostingUntil: null,
    expiresAt: "2030-01-01T00:00:00.000Z",
    ...overrides,
  };
}

describe("licence sign / verify", () => {
  it("verifies a correctly signed licence (raw key and KeyObject)", () => {
    const signed = signLicence(samplePayload(), privateKey);
    expect(verifyLicence(signed, pubRaw).valid).toBe(true);
    expect(verifyLicence(signed, publicKey).valid).toBe(true);
    expect(verifyLicence(signed, pubRaw).payload?.customerId).toBe("cust-1");
  });

  it("rejects a tampered payload (any byte)", () => {
    const signed = signLicence(samplePayload(), privateKey);
    const tampered = {
      ...signed,
      payload: { ...signed.payload, limits: { ...signed.payload.limits, users: 999 } },
    };
    expect(verifyLicence(tampered, pubRaw).valid).toBe(false);
  });

  it("rejects a signature from the wrong key (embedded dev key)", () => {
    const signed = signLicence(samplePayload(), privateKey);
    expect(verifyLicence(signed, COMPASS_LICENCE_PUBLIC_KEY).valid).toBe(false);
  });

  it("rejects a malformed document without throwing", () => {
    expect(verifyLicence(null, pubRaw).valid).toBe(false);
    expect(verifyLicence({ payload: {}, signature: "x" }, pubRaw).valid).toBe(false);
    expect(
      verifyLicence({ payload: samplePayload(), signature: "not-64-bytes" }, pubRaw).valid,
    ).toBe(false);
  });
});

describe("effective licence / demo mode", () => {
  it("falls back to demo mode when no licence is installed", () => {
    const eff = resolveEffectiveLicence(null);
    expect(eff.source).toBe("demo");
    expect(eff.payload).toEqual(DEMO_LICENCE);
    expect(eff.serviceStatus).toBe("ok");
    expect(eff.payload.limits).toEqual({ locations: 1, terminals: 2, users: 3 });
  });

  it("uses an installed payload and computes service status", () => {
    const payload = samplePayload();
    const before = resolveEffectiveLicence(payload, new Date("2026-02-01T00:00:00.000Z"));
    expect(before.source).toBe("licence");
    expect(before.serviceStatus).toBe("ok");
    const after = resolveEffectiveLicence(payload, new Date("2026-06-01T00:00:00.000Z"));
    expect(after.serviceStatus).toBe("support_expired");
  });

  it("service expiry only flags; demo never expires", () => {
    expect(serviceStatusOf(DEMO_LICENCE)).toBe("ok");
  });
});

describe("module licensing", () => {
  it("always-on modules are always licensed; licensable ones must be listed", () => {
    const payload = samplePayload({ modules: ["pos-core"] });
    expect(isModuleLicensed(payload, "audit")).toBe(true); // always-on
    expect(isModuleLicensed(payload, "pos-core")).toBe(true);
    expect(isModuleLicensed(payload, "loyalty")).toBe(false);
    expect(isModuleLicensed(payload, "nope")).toBe(false);
  });

  it("licensedModuleIds includes dependency closure and drops always-on", () => {
    const payload = samplePayload({ modules: ["customer-credit"] });
    expect(licensedModuleIds(payload).sort()).toEqual(["customer-credit", "customers"]);
  });

  it("withinLimit treats null as unlimited", () => {
    expect(withinLimit(5, 5)).toBe(true);
    expect(withinLimit(6, 5)).toBe(false);
    expect(withinLimit(1_000_000, null)).toBe(true);
  });
});
