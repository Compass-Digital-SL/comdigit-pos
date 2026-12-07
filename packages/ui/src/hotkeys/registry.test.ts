import { describe, expect, it, vi } from "vitest";
import { canonicalChord, createHotkeyRegistry, eventChord } from "./registry.js";

function keyEvent(init: Partial<KeyboardEventInit> & { key: string }): KeyboardEvent {
  return new KeyboardEvent("keydown", init);
}

describe("canonicalChord", () => {
  it("normalises modifier aliases and order", () => {
    expect(canonicalChord("Ctrl+K")).toBe("mod+k");
    expect(canonicalChord("cmd+k")).toBe("mod+k");
    expect(canonicalChord("shift+mod+K")).toBe("mod+shift+k");
    expect(canonicalChord("alt+shift+p")).toBe("alt+shift+p");
  });
});

describe("eventChord", () => {
  it("resolves `mod` to ctrl off mac and meta on mac", () => {
    expect(eventChord(keyEvent({ key: "k", ctrlKey: true }), "other")).toBe("mod+k");
    expect(eventChord(keyEvent({ key: "k", metaKey: true }), "mac")).toBe("mod+k");
    expect(eventChord(keyEvent({ key: "k", ctrlKey: true }), "mac")).toBe("k");
  });
});

describe("createHotkeyRegistry", () => {
  it("registers, lists and unregisters commands", () => {
    const reg = createHotkeyRegistry();
    const dispose = reg.register({ id: "a", label: "A", run: () => {} });
    expect(reg.list().map((c) => c.id)).toEqual(["a"]);
    dispose();
    expect(reg.list()).toEqual([]);
  });

  it("hides disabled commands", () => {
    const reg = createHotkeyRegistry();
    reg.register({ id: "a", label: "A", enabled: false, run: () => {} });
    expect(reg.list()).toEqual([]);
  });

  it("matches a single-combo hotkey to a command", () => {
    const reg = createHotkeyRegistry();
    const run = vi.fn();
    reg.register({ id: "open", label: "Open", hotkey: "mod+k", run });
    const match = reg.match(keyEvent({ key: "k", ctrlKey: true }), "other");
    expect(match?.id).toBe("open");
    // Chord hotkeys are not matched here.
    reg.register({ id: "seq", label: "Seq", hotkey: "g d", run: () => {} });
    expect(reg.match(keyEvent({ key: "g" }), "other")).toBeUndefined();
  });

  it("notifies subscribers on change", () => {
    const reg = createHotkeyRegistry();
    const listener = vi.fn();
    const unsub = reg.subscribe(listener);
    reg.register({ id: "a", label: "A", run: () => {} });
    expect(listener).toHaveBeenCalledTimes(1);
    unsub();
  });
});
