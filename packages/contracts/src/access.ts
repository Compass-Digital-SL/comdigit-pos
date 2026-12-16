import { z } from "zod";

/**
 * Access-control and audit DTOs (T09), shared by the API and its clients/SDK.
 * Covers the effective-permissions endpoint (`/me/permissions`), the manager
 * override request/consume flow, and the audit query + chain-verification
 * routes. Role and membership administration UI is T12; these are the runtime
 * surfaces the POS and back office need now.
 */

// --- Effective permissions (/me/permissions) -------------------------------

export const DiscountLimitsDto = z.object({
  /** Max line discount, parts-per-million (100% = 1_000_000). */
  maxLinePpm: z.number().int(),
  /** Max order discount, parts-per-million. */
  maxOrderPpm: z.number().int(),
  /** Reserved (T14): absolute per-line cap in minor units, as a string, or null. */
  maxLineAmountMinor: z.string().nullable(),
});
export type DiscountLimitsDto = z.infer<typeof DiscountLimitsDto>;

export const MyPermissionsResponse = z.object({
  userId: z.string().nullable(),
  tenantId: z.string(),
  /** The location the permissions were resolved for (request or membership default). */
  locationId: z.string().nullable(),
  /** Compass platform staff hold every permission implicitly. */
  isPlatformAdmin: z.boolean(),
  /** Effective permission keys at the resolved location, sorted. */
  permissions: z.array(z.string()),
  /** The most generous discount ceiling across the user's applicable roles. */
  discountLimits: DiscountLimitsDto,
});
export type MyPermissionsResponse = z.infer<typeof MyPermissionsResponse>;

// --- Manager override ------------------------------------------------------

/** The action/context an override is requested for. `context` is hashed and bound to the token. */
export const OverrideContext = z.record(z.string(), z.unknown());
export type OverrideContext = z.infer<typeof OverrideContext>;

export const OverrideRequestBody = z.object({
  /** The permission key the override authorises (e.g. `sales.void`). */
  action: z.string().min(1),
  /** Opaque action context; its canonical hash binds the token. */
  context: OverrideContext.default({}),
  /** The approving supervisor's email (online password path; POS PIN is T20). */
  approverEmail: z.string().email(),
  /** The approving supervisor's password. */
  approverPassword: z.string().min(1),
});
export type OverrideRequestBody = z.infer<typeof OverrideRequestBody>;

export const OverrideRequestResponse = z.object({
  /** The single-use override token (returned once; only its hash is stored). */
  token: z.string(),
  action: z.string(),
  /** When the token expires (ISO 8601). */
  expiresAt: z.string(),
  /** The context hash the token is bound to. */
  contextHash: z.string(),
});
export type OverrideRequestResponse = z.infer<typeof OverrideRequestResponse>;

export const OverrideConsumeBody = z.object({
  token: z.string().min(1),
  action: z.string().min(1),
  context: OverrideContext.default({}),
});
export type OverrideConsumeBody = z.infer<typeof OverrideConsumeBody>;

export const OverrideConsumeResponse = z.object({
  ok: z.boolean(),
  action: z.string(),
});
export type OverrideConsumeResponse = z.infer<typeof OverrideConsumeResponse>;

// --- Audit log -------------------------------------------------------------

export const AuditEntry = z.object({
  id: z.string(),
  /** Per-DB monotonic version; the chain order (as a string — it is a bigint). */
  rowVersion: z.string(),
  action: z.string(),
  entityType: z.string().nullable(),
  entityId: z.string().nullable(),
  actorUserId: z.string().nullable(),
  impersonatorUserId: z.string().nullable(),
  reason: z.string().nullable(),
  ip: z.string().nullable(),
  terminalId: z.string().nullable(),
  occurredAt: z.string(),
  hash: z.string(),
  prevHash: z.string().nullable(),
});
export type AuditEntry = z.infer<typeof AuditEntry>;

export const AuditQuery = z.object({
  action: z.string().optional(),
  entityType: z.string().optional(),
  entityId: z.string().optional(),
  actorUserId: z.string().optional(),
  /** Only rows at or after this instant (ISO 8601). */
  from: z.string().datetime().optional(),
  /** Only rows at or before this instant (ISO 8601). */
  to: z.string().datetime().optional(),
  /** Page size (default 100, max 500). */
  limit: z.coerce.number().int().min(1).max(500).optional(),
  /** Return rows with row_version below this cursor (for paging, newest first). */
  beforeRowVersion: z.string().optional(),
});
export type AuditQuery = z.infer<typeof AuditQuery>;

export const AuditQueryResponse = z.object({
  entries: z.array(AuditEntry),
  /** The row_version to pass as `beforeRowVersion` for the next page, or null. */
  nextCursor: z.string().nullable(),
});
export type AuditQueryResponse = z.infer<typeof AuditQueryResponse>;

export const AuditVerifyResponse = z.object({
  ok: z.boolean(),
  /** How many rows were checked. */
  checked: z.number().int(),
  /** The row_version where the chain first broke, or null when intact. */
  brokenAtRowVersion: z.string().nullable(),
});
export type AuditVerifyResponse = z.infer<typeof AuditVerifyResponse>;
