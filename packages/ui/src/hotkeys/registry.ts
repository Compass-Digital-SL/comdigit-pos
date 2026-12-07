/**
 * The keyboard-command registry. Every navigable action registers here once, so
 * the same list drives both global hotkeys and the Ctrl+K command palette —
 * which is how "`Ctrl+K` finds every navigable page" (T11) stays true by
 * construction. Pure and framework-agnostic; the React bindings live in
 * `use-hotkeys.ts`.
 */

export interface Command {
  /** Stable unique id. */
  id: string;
  /** Human-readable, already-translated label shown in the palette. */
  label: string;
  /** Optional group heading in the palette (e.g. "Navigation"). */
  group?: string;
  /** Extra search terms the palette matches against. */
  keywords?: readonly string[];
  /**
   * Optional hotkey, e.g. `"mod+k"`, `"g d"`, `"shift+?"`. `mod` is Ctrl on
   * Windows/Linux and Cmd on macOS. A space separates a multi-key chord.
   */
  hotkey?: string;
  /** Run the command. */
  run: () => void;
  /** When present and false, the command is inactive (hidden + not triggerable). */
  enabled?: boolean;
}

export interface HotkeyRegistry {
  register(command: Command): () => void;
  list(): Command[];
  /** The command bound to a single key event, if any (non-chord hotkeys only). */
  match(event: KeyboardEvent, platform?: Platform): Command | undefined;
  subscribe(listener: () => void): () => void;
}

export type Platform = "mac" | "other";

function detectPlatform(): Platform {
  if (typeof navigator === "undefined") return "other";
  const ua = `${navigator.platform} ${navigator.userAgent}`.toLowerCase();
  return /mac|iphone|ipad|ipod/.test(ua) ? "mac" : "other";
}

/** Canonical form of a single key chord from its parts, e.g. "mod+shift+k". */
function canonicalChord(raw: string): string {
  const parts = raw
    .toLowerCase()
    .split("+")
    .map((p) => p.trim())
    .filter(Boolean);
  const mods = new Set<string>();
  let key = "";
  for (const part of parts) {
    if (part === "mod" || part === "ctrl" || part === "control") mods.add("mod");
    else if (part === "meta" || part === "cmd" || part === "command") mods.add("mod");
    else if (part === "shift") mods.add("shift");
    else if (part === "alt" || part === "option") mods.add("alt");
    else key = part;
  }
  const order = ["mod", "alt", "shift"].filter((m) => mods.has(m));
  return [...order, key].filter(Boolean).join("+");
}

/** Canonical chord for a real keyboard event, with `mod` resolved per platform. */
export function eventChord(event: KeyboardEvent, platform: Platform = detectPlatform()): string {
  const mods: string[] = [];
  const modPressed = platform === "mac" ? event.metaKey : event.ctrlKey;
  if (modPressed) mods.push("mod");
  if (event.altKey) mods.push("alt");
  if (event.shiftKey) mods.push("shift");
  const key = event.key.length === 1 ? event.key.toLowerCase() : event.key.toLowerCase();
  return [...mods, key].filter(Boolean).join("+");
}

export function createHotkeyRegistry(): HotkeyRegistry {
  const commands = new Map<string, Command>();
  const listeners = new Set<() => void>();
  // A cached, stable snapshot so `useSyncExternalStore` does not loop: the same
  // array reference is returned until the command set actually changes.
  let snapshot: Command[] = [];
  const changed = () => {
    snapshot = [...commands.values()].filter((c) => c.enabled !== false);
    for (const l of listeners) l();
  };

  return {
    register(command) {
      commands.set(command.id, command);
      changed();
      return () => {
        if (commands.get(command.id) === command) {
          commands.delete(command.id);
          changed();
        }
      };
    },
    list() {
      return snapshot;
    },
    match(event, platform = detectPlatform()) {
      const chord = eventChord(event, platform);
      for (const command of commands.values()) {
        if (command.enabled === false || !command.hotkey) continue;
        if (command.hotkey.includes(" ")) continue; // chords handled by the sequence tracker
        if (canonicalChord(command.hotkey) === chord) return command;
      }
      return undefined;
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
  };
}

export { canonicalChord, detectPlatform };
