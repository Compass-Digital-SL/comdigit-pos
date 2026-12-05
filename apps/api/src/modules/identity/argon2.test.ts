import { describe, expect, it } from "vitest";
import { ARGON2ID_OPTIONS, hashPassword, verifyPassword } from "./argon2.js";

/**
 * Unit tests for the argon2id password hashing plugged into Better Auth
 * (security.md: argon2id, memory ≥ 19 MiB, t ≥ 2).
 */
describe("argon2id password hashing", () => {
  it("uses the OWASP baseline parameters", () => {
    expect(ARGON2ID_OPTIONS.memoryCost).toBeGreaterThanOrEqual(19_456);
    expect(ARGON2ID_OPTIONS.timeCost).toBeGreaterThanOrEqual(2);
  });

  it("produces an argon2id PHC string", async () => {
    const hash = await hashPassword("correct horse battery staple");
    expect(hash.startsWith("$argon2id$")).toBe(true);
  });

  it("verifies a correct password and rejects a wrong one", async () => {
    const hash = await hashPassword("S3cur3-p@ssphrase");
    expect(await verifyPassword({ hash, password: "S3cur3-p@ssphrase" })).toBe(true);
    expect(await verifyPassword({ hash, password: "wrong-password" })).toBe(false);
  });

  it("salts: the same password hashes differently each time", async () => {
    const a = await hashPassword("same-password-123");
    const b = await hashPassword("same-password-123");
    expect(a).not.toBe(b);
  });
});
