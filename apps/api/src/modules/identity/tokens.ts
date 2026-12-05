/**
 * Token policy for email verification and password reset (security.md:
 * "Email verification and reset tokens: single use, ≤ 30 min, hashed at rest").
 *
 * The lifetime and the hashed-at-rest storage are enforced by the Better Auth
 * configuration (`emailVerification.expiresIn`, `resetPasswordTokenExpiresIn`,
 * `verification.storeIdentifier: "hashed"`); these helpers centralise the policy
 * constants so the config and the tests agree on one source of truth.
 */

/** Maximum lifetime of a verification / reset token, in seconds (30 minutes). */
export const TOKEN_TTL_SECONDS = 30 * 60;

/** The security ceiling the policy must not exceed, in seconds. */
export const TOKEN_TTL_MAX_SECONDS = 30 * 60;

/** True when `ttlSeconds` is a positive value within the ≤ 30-minute ceiling. */
export function isTokenTtlWithinPolicy(ttlSeconds: number): boolean {
  return Number.isFinite(ttlSeconds) && ttlSeconds > 0 && ttlSeconds <= TOKEN_TTL_MAX_SECONDS;
}

/**
 * Whether a token minted at `issuedAt` is still valid at `now`, given the
 * policy TTL. Expiry is inclusive of the boundary (a token exactly at its
 * expiry instant is expired).
 */
export function isTokenExpired(
  issuedAt: Date,
  now: Date = new Date(),
  ttlSeconds: number = TOKEN_TTL_SECONDS,
): boolean {
  const ageSeconds = (now.getTime() - issuedAt.getTime()) / 1000;
  return ageSeconds >= ttlSeconds;
}
