import { describe, expect, it } from "vitest";
import {
  isTokenExpired,
  isTokenTtlWithinPolicy,
  TOKEN_TTL_MAX_SECONDS,
  TOKEN_TTL_SECONDS,
} from "./tokens.js";

/**
 * Unit tests for the verification / reset token policy (security.md: tokens are
 * single use, ≤ 30 min). The single-use and hashed-at-rest guarantees are
 * exercised end to end in the integration suite; these cover the TTL constants.
 */
describe("token policy", () => {
  it("sets the TTL at the 30-minute ceiling", () => {
    expect(TOKEN_TTL_SECONDS).toBe(30 * 60);
    expect(TOKEN_TTL_SECONDS).toBeLessThanOrEqual(TOKEN_TTL_MAX_SECONDS);
  });

  it("accepts only positive TTLs within the ceiling", () => {
    expect(isTokenTtlWithinPolicy(1)).toBe(true);
    expect(isTokenTtlWithinPolicy(TOKEN_TTL_MAX_SECONDS)).toBe(true);
    expect(isTokenTtlWithinPolicy(TOKEN_TTL_MAX_SECONDS + 1)).toBe(false);
    expect(isTokenTtlWithinPolicy(0)).toBe(false);
    expect(isTokenTtlWithinPolicy(-5)).toBe(false);
    expect(isTokenTtlWithinPolicy(Number.NaN)).toBe(false);
  });

  it("treats a token as expired at and after its TTL", () => {
    const issued = new Date("2026-01-01T00:00:00.000Z");
    const within = new Date("2026-01-01T00:29:59.000Z");
    const atExpiry = new Date("2026-01-01T00:30:00.000Z");
    const after = new Date("2026-01-01T00:31:00.000Z");
    expect(isTokenExpired(issued, within)).toBe(false);
    expect(isTokenExpired(issued, atExpiry)).toBe(true);
    expect(isTokenExpired(issued, after)).toBe(true);
  });
});
