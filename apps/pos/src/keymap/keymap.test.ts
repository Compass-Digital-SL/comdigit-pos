import { describe, expect, it } from "vitest";
import { chordFromEvent, normaliseChord, normaliseSequence } from "./chord.js";
import { DEFAULT_KEYMAP } from "./default-map.js";
import {
  type ActionDef,
  KeymapConflictError,
  KeymapRegistry,
  LockedActionError,
  UnknownActionError,
} from "./registry.js";

describe("chord normalisation", () => {
  it("is case- and order-insensitive for modifiers", () => {
    expect(normaliseChord("ctrl+l")).toBe("Ctrl+L");
    expect(normaliseChord("L+Control")).toBe("Ctrl+L");
    expect(normaliseChord("Shift+Ctrl+V")).toBe("Ctrl+Shift+V");
    expect(normaliseChord("cmd+k")).toBe("Meta+K");
  });

  it("canonicalises named keys", () => {
    expect(normaliseChord("esc")).toBe("Escape");
    expect(normaliseChord("up")).toBe("ArrowUp");
    expect(normaliseChord("f12")).toBe("F12");
  });

  it("rejects a chord with no non-modifier key", () => {
    expect(() => normaliseChord("Ctrl+Shift")).toThrow(/non-modifier key/);
  });

  it("rejects two non-modifier keys in one chord", () => {
    expect(() => normaliseChord("a+b")).toThrow(/exactly one non-modifier key/);
  });

  it("normalises sequences chord by chord", () => {
    expect(normaliseSequence("g d")).toBe("G D");
    expect(normaliseSequence("  ctrl+k   k ")).toBe("Ctrl+K K");
  });

  it("builds a canonical chord from a KeyboardEvent", () => {
    expect(chordFromEvent({ key: "l", ctrlKey: true })).toBe("Ctrl+L");
    expect(chordFromEvent({ key: "V", ctrlKey: true, shiftKey: true })).toBe("Ctrl+Shift+V");
    expect(chordFromEvent({ key: "F1" })).toBe("F1");
  });
});

describe("default keymap", () => {
  it("builds with no conflicts (build-time guard)", () => {
    expect(() => new KeymapRegistry(DEFAULT_KEYMAP)).not.toThrow();
  });

  it("has unique action ids", () => {
    const ids = DEFAULT_KEYMAP.map((a) => a.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("registers every shell action with a label key", () => {
    const registry = new KeymapRegistry(DEFAULT_KEYMAP);
    for (const action of DEFAULT_KEYMAP) {
      expect(registry.has(action.id)).toBe(true);
      expect(action.labelKey).toMatch(/^pos\.action\./);
    }
  });

  it("resolves a pressed chord to its action within scope", () => {
    const registry = new KeymapRegistry(DEFAULT_KEYMAP);
    expect(registry.resolve("selling", chordFromEvent({ key: "l", ctrlKey: true }))).toBe(
      "terminal.lock",
    );
    expect(registry.resolve("selling", "F12")).toBe("sale.pay");
    // `C` is the cash tender on the pay screen, nothing on the selling screen.
    expect(registry.resolve("pay", "C")).toBe("pay.cash");
    expect(registry.resolve("selling", "C")).toBeUndefined();
  });
});

describe("conflict detection", () => {
  const defs: ActionDef[] = [
    { id: "a", labelKey: "pos.action.a", scopes: ["selling"], defaultBinding: "F2" },
    { id: "b", labelKey: "pos.action.b", scopes: ["selling"], defaultBinding: "F3" },
  ];

  it("refuses a default map with a duplicate binding in a scope", () => {
    const clash: ActionDef[] = [
      { id: "a", labelKey: "pos.action.a", scopes: ["selling"], defaultBinding: "F2" },
      { id: "b", labelKey: "pos.action.b", scopes: ["selling"], defaultBinding: "f2" },
    ];
    expect(() => new KeymapRegistry(clash)).toThrow(KeymapConflictError);
  });

  it("allows the same binding on different scopes", () => {
    const crossScope: ActionDef[] = [
      { id: "a", labelKey: "pos.action.a", scopes: ["selling"], defaultBinding: "Enter" },
      { id: "b", labelKey: "pos.action.b", scopes: ["pay"], defaultBinding: "Enter" },
    ];
    expect(() => new KeymapRegistry(crossScope)).not.toThrow();
  });

  it("refuses a remap that conflicts and keeps the old binding", () => {
    const registry = new KeymapRegistry(defs);
    expect(() => registry.setBinding("b", "F2")).toThrow(KeymapConflictError);
    // rolled back: b still answers to its original chord
    expect(registry.bindingOf("b")).toBe("F3");
    expect(registry.resolve("selling", "F2")).toBe("a");
  });

  it("accepts a non-conflicting remap and reports the diff", () => {
    const registry = new KeymapRegistry(defs);
    registry.setBinding("b", "Ctrl+B");
    expect(registry.bindingOf("b")).toBe("Ctrl+B");
    expect(registry.resolve("selling", "Ctrl+B")).toBe("b");
    expect(registry.diffFromDefaults()).toEqual({ b: "Ctrl+B" });
  });

  it("applies persisted overrides at construction", () => {
    const registry = new KeymapRegistry(defs, { a: "Ctrl+A" });
    expect(registry.bindingOf("a")).toBe("Ctrl+A");
    expect(registry.resolve("selling", "F2")).toBeUndefined();
  });

  it("refuses overrides that conflict at construction", () => {
    expect(() => new KeymapRegistry(defs, { b: "F2" })).toThrow(KeymapConflictError);
  });
});

describe("locked bindings", () => {
  it("refuses to remap a locked action (F1 help)", () => {
    const registry = new KeymapRegistry(DEFAULT_KEYMAP);
    expect(() => registry.setBinding("help.overlay", "Ctrl+H")).toThrow(LockedActionError);
    expect(registry.bindingOf("help.overlay")).toBe("F1");
  });
});

describe("error cases", () => {
  it("throws for an unknown action", () => {
    const registry = new KeymapRegistry(DEFAULT_KEYMAP);
    expect(() => registry.setBinding("nope.missing", "F2")).toThrow(UnknownActionError);
    expect(() => registry.bindingOf("nope.missing")).toThrow(UnknownActionError);
  });
});
