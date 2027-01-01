import { describe, expect, it } from "vitest";
import {
  platformDefaults,
  resolveModuleSettings,
  SETTINGS_SCOPES,
  type SettingsScope,
  validateSettingsOverride,
} from "./settings.js";

describe("settings resolution", () => {
  it("falls back to platform (schema) defaults when nothing overrides", () => {
    expect(platformDefaults("pos-core")).toEqual({
      oversellAllow: false,
      oversellFlag: true,
      cashVarianceAlertMinor: 10_000,
      cashRoundingMinor: 0,
    });
    expect(resolveModuleSettings("pos-core")).toEqual(platformDefaults("pos-core"));
  });

  it("a more specific scope overrides a less specific one", () => {
    const resolved = resolveModuleSettings("pos-core", {
      tenant: { oversellAllow: true, cashRoundingMinor: 100 },
      location: { cashRoundingMinor: 50 },
      terminal: { oversellAllow: false },
    });
    expect(resolved).toEqual({
      oversellAllow: false, // terminal wins
      oversellFlag: true, // nobody set → default
      cashVarianceAlertMinor: 10_000,
      cashRoundingMinor: 50, // location wins over tenant
    });
  });

  it("rejects an invalid value by schema", () => {
    expect(() => validateSettingsOverride("batches-expiry", { nearExpiryDays: 0 })).toThrow();
    expect(() => validateSettingsOverride("batches-expiry", { nearExpiryDays: 90 })).not.toThrow();
  });

  it("throws on an unknown module", () => {
    expect(() => resolveModuleSettings("nope")).toThrow(/unknown module/);
  });

  it("property: the resolved value is the deepest scope that set a key, else default", () => {
    const defaults = platformDefaults<{ cashRoundingMinor: number }>("pos-core");
    // Each scope either sets cashRoundingMinor to a distinct value or leaves it unset.
    const scopes = [...SETTINGS_SCOPES].filter((s) => s !== "platform") as SettingsScope[];
    for (let mask = 0; mask < 1 << scopes.length; mask++) {
      const layers: Record<string, { cashRoundingMinor?: number }> = {};
      let expected = defaults.cashRoundingMinor;
      scopes.forEach((scope, i) => {
        if (mask & (1 << i)) {
          const value = (i + 1) * 10;
          layers[scope] = { cashRoundingMinor: value };
          expected = value; // later (deeper) scopes overwrite
        }
      });
      const resolved = resolveModuleSettings<{ cashRoundingMinor: number }>("pos-core", layers);
      expect(resolved.cashRoundingMinor).toBe(expected);
    }
  });
});
