/**
 * Keymap registry (T21, ADR-0009 / pos-keymap.md).
 *
 * Every desktop POS action is registered here with a default binding, a label
 * key (i18n) and an optional permission. The registry:
 *   - detects binding conflicts **within a screen scope** (two actions bound to
 *     the same chord/sequence) and refuses to build — this is the build-time
 *     guard a unit test pins;
 *   - resolves a pressed chord/sequence to an action id for a given scope;
 *   - supports per-terminal remaps that are refused if they introduce a
 *     conflict;
 *   - exposes the live map for the `F1` overlay.
 *
 * It is pure data + logic (no DOM, no IO) so it is fully unit-testable and can
 * run identically on the Tauri desktop app and the PWA.
 */

import { normaliseSequence } from "./chord.js";

/** Screens a binding is active on. Conflicts are scoped per screen. */
export type KeymapScope = "selling" | "pay";

export interface ActionDef {
  /** Stable id, e.g. `sale.pay`. Namespaced by area. */
  readonly id: string;
  /** i18n catalog key for the human label. */
  readonly labelKey: string;
  /** Screens this action is reachable on. */
  readonly scopes: readonly KeymapScope[];
  /** Default binding(s): one chord or a space-separated sequence. */
  readonly defaultBinding: string;
  /** Permission required to invoke, if any (else a manager override). */
  readonly permission?: string;
  /** True when the binding is intrinsic and may not be remapped (e.g. `F1`). */
  readonly locked?: boolean;
}

/** A resolved binding: the canonical sequence an action currently answers to. */
export interface ResolvedBinding {
  readonly actionId: string;
  readonly binding: string;
  readonly labelKey: string;
  readonly scopes: readonly KeymapScope[];
  readonly permission?: string;
  readonly locked: boolean;
}

export class KeymapConflictError extends Error {
  constructor(
    readonly binding: string,
    readonly scope: KeymapScope,
    readonly existingActionId: string,
    readonly incomingActionId: string,
  ) {
    super(
      `Key binding ${JSON.stringify(binding)} on the ${scope} screen is already ` +
        `bound to ${existingActionId}; cannot also bind ${incomingActionId}.`,
    );
    this.name = "KeymapConflictError";
  }
}

export class UnknownActionError extends Error {
  constructor(actionId: string) {
    super(`Unknown keymap action ${JSON.stringify(actionId)}.`);
    this.name = "UnknownActionError";
  }
}

export class LockedActionError extends Error {
  constructor(actionId: string) {
    super(`Action ${JSON.stringify(actionId)} has a locked binding and cannot be remapped.`);
    this.name = "LockedActionError";
  }
}

/** Per-terminal remap: action id → replacement binding (raw, un-normalised). */
export type RemapOverrides = Readonly<Record<string, string>>;

interface Entry {
  readonly def: ActionDef;
  binding: string; // canonical, current (after overrides)
}

export class KeymapRegistry {
  private readonly entries = new Map<string, Entry>();

  /**
   * Build a registry from action definitions and optional per-terminal
   * overrides. Throws {@link KeymapConflictError} on any conflicting binding —
   * this is what makes a bad default map or a bad remap fail loudly rather than
   * silently shadow another action.
   */
  constructor(defs: readonly ActionDef[], overrides: RemapOverrides = {}) {
    for (const def of defs) {
      if (this.entries.has(def.id)) {
        throw new Error(`Duplicate keymap action id ${JSON.stringify(def.id)}.`);
      }
      this.entries.set(def.id, {
        def,
        binding: normaliseSequence(def.defaultBinding),
      });
    }
    for (const [actionId, raw] of Object.entries(overrides)) {
      this.setBinding(actionId, raw);
    }
    this.assertNoConflicts();
  }

  /** Apply/replace a per-terminal binding for one action. Refuses conflicts. */
  setBinding(actionId: string, rawBinding: string): void {
    const entry = this.entries.get(actionId);
    if (!entry) throw new UnknownActionError(actionId);
    if (entry.def.locked) throw new LockedActionError(actionId);
    const binding = normaliseSequence(rawBinding);
    const previous = entry.binding;
    entry.binding = binding;
    try {
      this.assertNoConflicts();
    } catch (err) {
      entry.binding = previous; // roll back so the registry stays consistent
      throw err;
    }
  }

  /** Throw if any two actions share a binding within a scope. */
  private assertNoConflicts(): void {
    for (const scope of ["selling", "pay"] as const) {
      const seen = new Map<string, string>(); // binding → actionId
      for (const entry of this.entries.values()) {
        if (!entry.def.scopes.includes(scope)) continue;
        const existing = seen.get(entry.binding);
        if (existing && existing !== entry.def.id) {
          throw new KeymapConflictError(entry.binding, scope, existing, entry.def.id);
        }
        seen.set(entry.binding, entry.def.id);
      }
    }
  }

  /**
   * Resolve a pressed binding to an action id on a given scope, or `undefined`.
   * `rawBinding` is a canonical sequence (see `chordFromEvent`/`normaliseSequence`).
   */
  resolve(scope: KeymapScope, binding: string): string | undefined {
    for (const entry of this.entries.values()) {
      if (entry.def.scopes.includes(scope) && entry.binding === binding) {
        return entry.def.id;
      }
    }
    return undefined;
  }

  /** The current binding for an action. */
  bindingOf(actionId: string): string {
    const entry = this.entries.get(actionId);
    if (!entry) throw new UnknownActionError(actionId);
    return entry.binding;
  }

  /** Whether an action id is registered. */
  has(actionId: string): boolean {
    return this.entries.has(actionId);
  }

  /** The live map, for the `F1` overlay and settings UI. Ordered by id. */
  list(scope?: KeymapScope): ResolvedBinding[] {
    const out: ResolvedBinding[] = [];
    for (const entry of this.entries.values()) {
      if (scope && !entry.def.scopes.includes(scope)) continue;
      out.push({
        actionId: entry.def.id,
        binding: entry.binding,
        labelKey: entry.def.labelKey,
        scopes: entry.def.scopes,
        ...(entry.def.permission !== undefined ? { permission: entry.def.permission } : {}),
        locked: entry.def.locked ?? false,
      });
    }
    return out.sort((a, b) => a.actionId.localeCompare(b.actionId));
  }

  /** The per-terminal overrides that differ from the defaults (for persistence). */
  diffFromDefaults(): RemapOverrides {
    const out: Record<string, string> = {};
    for (const entry of this.entries.values()) {
      const def = normaliseSequence(entry.def.defaultBinding);
      if (entry.binding !== def) out[entry.def.id] = entry.binding;
    }
    return out;
  }
}
