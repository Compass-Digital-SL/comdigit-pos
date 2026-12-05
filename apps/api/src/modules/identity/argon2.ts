import { hash, verify } from "@node-rs/argon2";

/**
 * argon2id password hashing (security.md "argon2id, memory ≥ 19 MiB, t ≥ 2";
 * ADR-0009). These functions are plugged into Better Auth via
 * `emailAndPassword.password` so staff credentials are never hashed with the
 * library default (scrypt).
 *
 * Parameters follow the OWASP Password Storage Cheat Sheet argon2id baseline:
 *   - memoryCost 19456 KiB (= 19 MiB)
 *   - timeCost 2 iterations
 *   - parallelism 1
 * The algorithm is left at @node-rs/argon2's default, which is Argon2id; the
 * produced PHC string therefore begins `$argon2id$` (asserted in argon2.test.ts).
 */
export const ARGON2ID_OPTIONS = {
  memoryCost: 19_456,
  timeCost: 2,
  parallelism: 1,
} as const;

/** Hash a plaintext password with argon2id. Returns a PHC-format string. */
export function hashPassword(password: string): Promise<string> {
  return hash(password, ARGON2ID_OPTIONS);
}

/** Verify a plaintext password against a stored argon2id PHC string. */
export function verifyPassword(data: { hash: string; password: string }): Promise<boolean> {
  return verify(data.hash, data.password);
}
