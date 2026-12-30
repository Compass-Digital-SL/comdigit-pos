/** Public surface of the POS offline auth layer (T21). */

export {
  DEFAULT_PIN_GUARD,
  PinGuard,
  type PinGuardConfig,
  type PinGuardStatus,
} from "./pin-guard.js";
export {
  assertPinShape,
  DEFAULT_ARGON2_ITERATIONS,
  DEFAULT_ARGON2_MEMORY_KIB,
  DEFAULT_ARGON2_PARALLELISM,
  DEFAULT_PBKDF2_ITERATIONS,
  hashPin,
  hashPinArgon2id,
  InvalidPinShapeError,
  type PinHash,
  type PinKdf,
  verifyPin,
} from "./pin-kdf.js";
export { PinStore } from "./pin-store.js";
export {
  DEFAULT_SESSION_LOCK,
  SessionLock,
  type SessionLockConfig,
  type SessionState,
} from "./session-lock.js";
