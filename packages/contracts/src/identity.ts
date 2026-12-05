import { z } from "zod";

/**
 * Identity DTOs (T07), shared by the API and its clients/SDK. The staff auth
 * flows themselves (sign-in, verify, reset, 2FA) are served by Better Auth at
 * `/api/auth/*` with its own schemas; these contracts cover the thin `identity`
 * module routes in the API route registry that expose the current user and
 * their sessions.
 */

/** The authenticated staff user, as returned by `GET /identity/me`. */
export const CurrentUser = z.object({
  id: z.string(),
  email: z.string().email(),
  name: z.string(),
  emailVerified: z.boolean(),
  twoFactorEnabled: z.boolean(),
});
export type CurrentUser = z.infer<typeof CurrentUser>;

export const CurrentUserResponse = z.object({ user: CurrentUser });
export type CurrentUserResponse = z.infer<typeof CurrentUserResponse>;

/** One active session for the current user. */
export const SessionInfo = z.object({
  id: z.string(),
  createdAt: z.string(),
  expiresAt: z.string(),
  ipAddress: z.string().nullable(),
  userAgent: z.string().nullable(),
  current: z.boolean(),
});
export type SessionInfo = z.infer<typeof SessionInfo>;

export const ListSessionsResponse = z.object({ sessions: z.array(SessionInfo) });
export type ListSessionsResponse = z.infer<typeof ListSessionsResponse>;

/** Revoke one session by its token, or every *other* session. */
export const RevokeSessionBody = z
  .object({
    token: z.string().min(1).optional(),
    others: z.boolean().optional(),
  })
  .refine((v) => Boolean(v.token) !== Boolean(v.others), {
    message: "Provide exactly one of `token` or `others: true`.",
  });
export type RevokeSessionBody = z.infer<typeof RevokeSessionBody>;

export const RevokeSessionResponse = z.object({ revoked: z.boolean() });
export type RevokeSessionResponse = z.infer<typeof RevokeSessionResponse>;
