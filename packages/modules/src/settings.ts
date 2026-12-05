/**
 * Hierarchical settings resolution (T10; ADR-0017 "settings hierarchy").
 *
 * Settings are resolved across four levels, most specific wins:
 *
 *   platform defaults  →  tenant  →  location  →  terminal
 *
 * The **platform defaults** are the Zod schema defaults of the module
 * (`defineModule({ settings })`). Each lower level supplies a partial override
 * (only the keys it changes). `resolveModuleSettings` overlays the provided
 * layers in order and then validates the merged object against the module's
 * schema — so an invalid stored value is rejected, and any key no level set
 * falls back to its platform default.
 *
 * This is pure (no IO): the API's settings service loads the stored rows and
 * hands them here; the merge is property-tested.
 */

import type { ZodType } from "zod";
import { getModule } from "./module-registry.js";

/** The four scopes, from least to most specific. */
export const SETTINGS_SCOPES = ["platform", "tenant", "location", "terminal"] as const;
export type SettingsScope = (typeof SETTINGS_SCOPES)[number];

/** A partial override at one scope. Absent/undefined keys do not override. */
export type SettingsOverride = Record<string, unknown>;

/** The overrides for each scope (any may be omitted). */
export type SettingsLayers = Partial<Record<SettingsScope, SettingsOverride>>;

/** The platform-default settings object for a module (its schema defaults). */
export function platformDefaults<T = Record<string, unknown>>(moduleId: string): T {
  const schema = schemaFor(moduleId);
  return schema.parse({}) as T;
}

function schemaFor(moduleId: string): ZodType {
  const mod = getModule(moduleId);
  if (!mod) throw new Error(`unknown module '${moduleId}'`);
  return mod.settings;
}

/** Shallow-merge of a lower override onto a base (only defined values override). */
function overlay(base: SettingsOverride, over: SettingsOverride | undefined): SettingsOverride {
  if (!over) return base;
  const out = { ...base };
  for (const [key, value] of Object.entries(over)) {
    if (value !== undefined) out[key] = value;
  }
  return out;
}

/**
 * Resolve a module's effective settings from the layered overrides. Overlays
 * tenant → location → terminal onto an empty base in scope order, then parses
 * the result through the module schema (which fills unset keys with their
 * defaults and rejects invalid values). A `platform`-scope override, if given,
 * is applied first (it tunes the platform default before the tenant layer).
 *
 * @throws ZodError when a merged value does not satisfy the module's schema.
 */
export function resolveModuleSettings<T = Record<string, unknown>>(
  moduleId: string,
  layers: SettingsLayers = {},
): T {
  const schema = schemaFor(moduleId);
  let merged: SettingsOverride = {};
  for (const scope of SETTINGS_SCOPES) {
    merged = overlay(merged, layers[scope]);
  }
  return schema.parse(merged) as T;
}

/**
 * Validate a partial override for a module without resolving the hierarchy: the
 * override is merged onto the platform defaults and parsed, so a single bad
 * value is rejected at write time with a clear error. Returns the parsed,
 * complete settings object the override would produce on its own.
 *
 * @throws ZodError when the override is invalid for the module's schema.
 */
export function validateSettingsOverride<T = Record<string, unknown>>(
  moduleId: string,
  override: SettingsOverride,
): T {
  return resolveModuleSettings<T>(moduleId, { tenant: override });
}
