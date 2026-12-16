import { z } from "zod";

/**
 * Support-impersonation DTOs (T12; security.md "support impersonation"). A
 * tenant owner/admin grants time-boxed consent (≤ 4 h); Compass platform staff
 * then start a session against that consent, which makes their requests act as a
 * tenant user with both identities recorded on every audit row, and which
 * auto-expires. Shared by the API and its clients/SDK.
 */

/** The hard ceiling on a consent grant's duration (security.md: ≤ 4 h). */
export const MAX_CONSENT_MINUTES = 240;

export const GrantConsentBody = z.object({
  /** Why support access is being granted (shown to the owner and audited). */
  reason: z.string().max(500).optional(),
  /** Consent lifetime in minutes (1 … 240). */
  durationMinutes: z.number().int().min(1).max(MAX_CONSENT_MINUTES),
});
export type GrantConsentBody = z.infer<typeof GrantConsentBody>;

export const ConsentSummary = z.object({
  id: z.string(),
  grantedBy: z.string(),
  reason: z.string().nullable(),
  expiresAt: z.string(),
  revokedAt: z.string().nullable(),
  /** True when the grant is neither revoked nor expired. */
  active: z.boolean(),
});
export type ConsentSummary = z.infer<typeof ConsentSummary>;

export const ConsentStatusResponse = z.object({
  /** The current (active or most recent) consent grant, or null if none. */
  grant: ConsentSummary.nullable(),
});
export type ConsentStatusResponse = z.infer<typeof ConsentStatusResponse>;

export const StartImpersonationBody = z.object({
  /** The tenant user to act as during the session. */
  targetUserId: z.string().min(1),
});
export type StartImpersonationBody = z.infer<typeof StartImpersonationBody>;

export const StartImpersonationResponse = z.object({
  sessionId: z.string(),
  /** The session token (returned once); sent as `x-impersonation-token` per request. */
  token: z.string(),
  targetUserId: z.string(),
  /** When the session auto-expires (ISO 8601; never later than the grant). */
  expiresAt: z.string(),
});
export type StartImpersonationResponse = z.infer<typeof StartImpersonationResponse>;

export const EndImpersonationResponse = z.object({ ok: z.boolean() });
export type EndImpersonationResponse = z.infer<typeof EndImpersonationResponse>;

/** The active impersonation on the current request (drives the UI banner). */
export const ImpersonationStatusResponse = z.object({
  active: z.boolean(),
  impersonatorUserId: z.string().nullable(),
  targetUserId: z.string().nullable(),
  expiresAt: z.string().nullable(),
});
export type ImpersonationStatusResponse = z.infer<typeof ImpersonationStatusResponse>;
