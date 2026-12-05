/**
 * The `identity` module (T07) — staff authentication via Better Auth. Public
 * surface: the Better Auth factory, its registry routes, and the password-
 * hashing + token-policy utilities other code may reuse. Other modules must not
 * reach into the Better Auth internals or the auth tables directly.
 */

export { ARGON2ID_OPTIONS, hashPassword, verifyPassword } from "./argon2.js";
export { type Auth, type CreateAuthDeps, createAuth } from "./auth.js";
export { identityRoutes } from "./routes.js";
export { resetPasswordEmail, verificationEmail } from "./templates.js";
export {
  isTokenExpired,
  isTokenTtlWithinPolicy,
  TOKEN_TTL_MAX_SECONDS,
  TOKEN_TTL_SECONDS,
} from "./tokens.js";
