import { describe, expect, it } from "vitest";
import { DEFAULT_PIN_GUARD, PinGuard } from "./pin-guard.js";
import { hashPin, hashPinArgon2id, InvalidPinShapeError, verifyPin } from "./pin-kdf.js";
import { SessionLock } from "./session-lock.js";

const PEPPER = "device-pepper-abc";

describe("PIN hashing (offline verify)", () => {
  // Low iteration count keeps the suite fast; production uses the default.
  const iters = 1000;

  it("verifies a correct PIN and rejects a wrong one", async () => {
    const stored = await hashPin("1234", PEPPER, iters);
    expect(await verifyPin("1234", PEPPER, stored)).toBe(true);
    expect(await verifyPin("1235", PEPPER, stored)).toBe(false);
  });

  it("is bound to the device pepper", async () => {
    const stored = await hashPin("4321", PEPPER, iters);
    expect(await verifyPin("4321", "other-pepper", stored)).toBe(false);
  });

  it("produces a distinct salt each time", async () => {
    const a = await hashPin("1234", PEPPER, iters);
    const b = await hashPin("1234", PEPPER, iters);
    expect(a.salt).not.toBe(b.salt);
    expect(a.hash).not.toBe(b.hash);
    expect(await verifyPin("1234", PEPPER, a)).toBe(true);
    expect(await verifyPin("1234", PEPPER, b)).toBe(true);
  });

  it("rejects malformed PINs", async () => {
    await expect(hashPin("12", PEPPER, iters)).rejects.toThrow(InvalidPinShapeError);
    await expect(hashPin("abcd", PEPPER, iters)).rejects.toThrow(InvalidPinShapeError);
    await expect(hashPin("1234567", PEPPER, iters)).rejects.toThrow(InvalidPinShapeError);
  });
});

describe("PIN hashing — argon2id swap-in (ADR-0009)", () => {
  // Low cost keeps the suite fast; the terminal uses the memory-hard defaults.
  const params = { iterations: 1, memoryKiB: 256, parallelism: 1 } as const;

  it("verifies through the same verifyPin, dispatching on the kdf tag", async () => {
    const stored = await hashPinArgon2id("1234", PEPPER, params);
    expect(stored.kdf).toBe("argon2id");
    expect(stored.memoryKiB).toBe(256);
    expect(await verifyPin("1234", PEPPER, stored)).toBe(true);
    expect(await verifyPin("1235", PEPPER, stored)).toBe(false);
  });

  it("is bound to the device pepper and salted per hash", async () => {
    const a = await hashPinArgon2id("4321", PEPPER, params);
    const b = await hashPinArgon2id("4321", PEPPER, params);
    expect(a.salt).not.toBe(b.salt);
    expect(await verifyPin("4321", "other-pepper", a)).toBe(false);
  });

  it("rejects malformed PINs before hashing", async () => {
    await expect(hashPinArgon2id("12", PEPPER, params)).rejects.toThrow(InvalidPinShapeError);
  });
});

describe("PIN lockout", () => {
  it("counts down remaining attempts and locks out", () => {
    const guard = new PinGuard({ maxAttempts: 3, lockoutMs: 1000 });
    expect(guard.status(0).remainingAttempts).toBe(3);
    guard.recordFailure(0);
    guard.recordFailure(0);
    expect(guard.status(0)).toMatchObject({ lockedOut: false, remainingAttempts: 1 });
    const locked = guard.recordFailure(0);
    expect(locked).toMatchObject({ lockedOut: true, lockedUntil: 1000 });
    expect(guard.isLockedOut(999)).toBe(true);
    expect(guard.isLockedOut(1000)).toBe(false);
  });

  it("resets the counter after a successful entry", () => {
    const guard = new PinGuard({ maxAttempts: 3, lockoutMs: 1000 });
    guard.recordFailure(0);
    guard.recordFailure(0);
    guard.recordSuccess();
    expect(guard.status(0).remainingAttempts).toBe(3);
  });

  it("resets after an elapsed lockout, giving a fresh set of attempts", () => {
    const guard = new PinGuard({ maxAttempts: 2, lockoutMs: 500 });
    guard.recordFailure(0);
    guard.recordFailure(0); // locked until 500
    expect(guard.isLockedOut(400)).toBe(true);
    const after = guard.recordFailure(600); // lockout elapsed: counts as attempt 1
    expect(after).toMatchObject({ lockedOut: false, remainingAttempts: 1 });
  });

  it("exposes sensible defaults", () => {
    expect(DEFAULT_PIN_GUARD.maxAttempts).toBeGreaterThanOrEqual(3);
  });
});

describe("session lock", () => {
  it("starts locked and unlocks for a verified cashier", () => {
    const lock = new SessionLock({ autoLockMs: 1000 });
    expect(lock.isLocked()).toBe(true);
    lock.unlock("cashier-1", 0);
    expect(lock.state()).toMatchObject({ locked: false, cashierId: "cashier-1" });
  });

  it("auto-locks after the idle timeout", () => {
    const lock = new SessionLock({ autoLockMs: 1000 });
    lock.unlock("cashier-1", 0);
    lock.touch(500);
    expect(lock.isAutoLockDue(1400)).toBe(false); // 1400-500 < 1000
    expect(lock.enforceAutoLock(1600)).toBe(true); // 1600-500 >= 1000
    expect(lock.isLocked()).toBe(true);
  });

  it("does not auto-lock while already locked", () => {
    const lock = new SessionLock({ autoLockMs: 1000 });
    expect(lock.enforceAutoLock(100_000)).toBe(false);
  });

  it("locks immediately on Ctrl+L and on cashier switch", () => {
    const lock = new SessionLock({ autoLockMs: 0 });
    lock.unlock("cashier-1", 0);
    lock.lock();
    expect(lock.isLocked()).toBe(true);
    lock.unlock("cashier-1", 10);
    lock.beginCashierSwitch();
    expect(lock.isLocked()).toBe(true);
    lock.unlock("cashier-2", 20);
    expect(lock.state().cashierId).toBe("cashier-2");
  });

  it("treats autoLockMs<=0 as disabled", () => {
    const lock = new SessionLock({ autoLockMs: 0 });
    lock.unlock("c", 0);
    expect(lock.isAutoLockDue(1_000_000)).toBe(false);
  });
});

describe("PIN store", () => {
  it("verifies per cashier and identifies a PIN on a shared terminal", async () => {
    const { PinStore } = await import("./pin-store.js");
    const store = new PinStore(PEPPER);
    await store.set("u1", "1234");
    await store.set("u2", "5678");
    expect(store.size).toBe(2);
    expect(await store.verify("u1", "1234")).toBe(true);
    expect(await store.verify("u1", "5678")).toBe(false);
    expect(await store.verify("missing", "1234")).toBe(false);
    expect(await store.identify("5678")).toBe("u2");
    expect(await store.identify("0000")).toBeUndefined();
  });

  it("round-trips through a snapshot", async () => {
    const { PinStore } = await import("./pin-store.js");
    const a = new PinStore(PEPPER);
    await a.set("u1", "4242");
    const b = new PinStore(PEPPER, a.snapshot());
    expect(await b.verify("u1", "4242")).toBe(true);
  });
});
