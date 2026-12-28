/** Public surface of the POS offline auth layer (T21). */

export {
  DEFAULT_PIN_GUARD,
  PinGuard,
  type PinGuardConfig,
  type PinGuardStatus,
} from "./pin-guard.js";
export {
  assertPinShape,
  DEFAULT_PBKDF2_ITERATIONS,
  hashPin,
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
