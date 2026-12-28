/**
 * Chord parsing and normalisation for the keymap registry (T21).
 *
 * A *chord* is a single key press with optional modifiers, e.g. `Ctrl+L`,
 * `Ctrl+Shift+V`, `F12`. A *sequence* is one or more chords pressed in order,
 * e.g. `g d`, or what a programmable POS keyboard emits as a macro. Sequences
 * are written space-separated. Everything is normalised to a canonical string
 * so that `ctrl+l`, `Control+L` and `L+Ctrl` all compare equal.
 */

export type Modifier = "Ctrl" | "Alt" | "Shift" | "Meta";

/** Canonical modifier order — keep stable so normalised chords are comparable. */
const MODIFIER_ORDER: readonly Modifier[] = ["Ctrl", "Alt", "Shift", "Meta"];

const MODIFIER_ALIASES: Record<string, Modifier> = {
  ctrl: "Ctrl",
  control: "Ctrl",
  ctl: "Ctrl",
  alt: "Alt",
  option: "Alt",
  opt: "Alt",
  shift: "Shift",
  meta: "Meta",
  cmd: "Meta",
  command: "Meta",
  win: "Meta",
  super: "Meta",
};

/** Keys whose single-character name we uppercase so `a` and `A` match. */
function canonicalKey(raw: string): string {
  const key = raw.trim();
  if (key.length === 0) return key;
  // Named keys (Enter, Escape, F1, ArrowUp…) keep their given casing style but
  // are matched case-insensitively against the known set below. Single printable
  // characters are uppercased so letter bindings are case-insensitive.
  if (key.length === 1) return key.toUpperCase();
  return NAMED_KEYS[key.toLowerCase()] ?? key;
}

/** Canonical spellings for the named keys the POS uses. */
const NAMED_KEYS: Record<string, string> = {
  enter: "Enter",
  esc: "Escape",
  escape: "Escape",
  tab: "Tab",
  space: "Space",
  backspace: "Backspace",
  delete: "Delete",
  del: "Delete",
  up: "ArrowUp",
  arrowup: "ArrowUp",
  down: "ArrowDown",
  arrowdown: "ArrowDown",
  left: "ArrowLeft",
  arrowleft: "ArrowLeft",
  right: "ArrowRight",
  arrowright: "ArrowRight",
  plus: "+",
  minus: "-",
  f1: "F1",
  f2: "F2",
  f3: "F3",
  f4: "F4",
  f5: "F5",
  f6: "F6",
  f7: "F7",
  f8: "F8",
  f9: "F9",
  f10: "F10",
  f11: "F11",
  f12: "F12",
};

export class InvalidChordError extends Error {
  constructor(input: string, reason: string) {
    super(`Invalid key binding ${JSON.stringify(input)}: ${reason}`);
    this.name = "InvalidChordError";
  }
}

/**
 * Normalise a single chord (`Ctrl+Shift+V`) to a canonical string
 * (`Ctrl+Shift+V` with modifiers in a fixed order and one non-modifier key).
 */
export function normaliseChord(input: string): string {
  const trimmed = input.trim();
  if (trimmed.length === 0) throw new InvalidChordError(input, "empty");

  // `+` is both the modifier separator and a valid key. Peel off a literal `+`
  // key first (`"+"`, or `"Ctrl++"`) so the split below only sees separators.
  let keyIsPlus = false;
  let work = trimmed;
  if (work === "+") {
    keyIsPlus = true;
    work = "";
  } else if (work.endsWith("++")) {
    keyIsPlus = true;
    work = work.slice(0, -1); // "Ctrl++" -> "Ctrl+"
  }

  const parts = work
    .split("+")
    .map((p) => p.trim())
    .filter((p) => p.length > 0);

  const modifiers = new Set<Modifier>();
  const keys: string[] = [];
  for (const part of parts) {
    const asModifier = MODIFIER_ALIASES[part.toLowerCase()];
    if (asModifier) {
      modifiers.add(asModifier);
    } else {
      keys.push(canonicalKey(part));
    }
  }
  if (keyIsPlus) keys.push("+");

  if (keys.length === 0) {
    throw new InvalidChordError(input, "a chord needs a non-modifier key");
  }
  if (keys.length > 1) {
    throw new InvalidChordError(
      input,
      `a chord has exactly one non-modifier key (got ${keys.join(", ")}); use a space for a sequence`,
    );
  }

  const orderedModifiers = MODIFIER_ORDER.filter((m) => modifiers.has(m));
  return [...orderedModifiers, keys[0]].join("+");
}

/**
 * Normalise a binding that may be a multi-chord sequence (`g d`, `3 *`).
 * Returned as the canonical chords joined by a single space.
 */
export function normaliseSequence(input: string): string {
  const chords = input
    .trim()
    .split(/\s+/)
    .filter((c) => c.length > 0);
  if (chords.length === 0) throw new InvalidChordError(input, "empty");
  return chords.map(normaliseChord).join(" ");
}

/** Build the canonical chord string for a real `KeyboardEvent`. */
export function chordFromEvent(event: {
  key: string;
  ctrlKey?: boolean;
  altKey?: boolean;
  shiftKey?: boolean;
  metaKey?: boolean;
}): string {
  const modifiers: Modifier[] = [];
  if (event.ctrlKey) modifiers.push("Ctrl");
  if (event.altKey) modifiers.push("Alt");
  if (event.shiftKey) modifiers.push("Shift");
  if (event.metaKey) modifiers.push("Meta");
  const ordered = MODIFIER_ORDER.filter((m) => modifiers.includes(m));
  return [...ordered, canonicalKey(event.key)].join("+");
}
