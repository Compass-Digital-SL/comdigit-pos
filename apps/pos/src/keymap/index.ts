/** Public surface of the POS keymap registry (T21). */
export {
  chordFromEvent,
  InvalidChordError,
  type Modifier,
  normaliseChord,
  normaliseSequence,
} from "./chord.js";
export { DEFAULT_KEYMAP } from "./default-map.js";
export {
  type ActionDef,
  KeymapConflictError,
  KeymapRegistry,
  type KeymapScope,
  LockedActionError,
  type RemapOverrides,
  type ResolvedBinding,
  UnknownActionError,
} from "./registry.js";
