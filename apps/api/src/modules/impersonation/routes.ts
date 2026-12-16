import {
  ConsentStatusResponse,
  ConsentSummary,
  EndImpersonationResponse,
  GrantConsentBody,
  ImpersonationStatusResponse,
  StartImpersonationBody,
  StartImpersonationResponse,
} from "@comdigit/contracts";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";
import {
  consentStatus,
  endImpersonation,
  grantConsent,
  impersonationStatus,
  revokeConsent,
  startImpersonation,
} from "./service.js";

/**
 * Support-impersonation routes (T12). Consent is a tenant-admin action gated by
 * `users.manage`; starting/ending a session is gated by `platform.impersonate`
 * — a non-assignable permission, so only a Compass platform admin (who bypasses
 * the guard) passes. The status route is self-service so the banner can read the
 * current impersonation even while acting as the target user.
 */

const grantConsentRoute = defineRoute({
  method: "POST",
  url: "/impersonation/consent",
  module: "impersonation",
  permission: "users.manage",
  rateClass: "write",
  summary: "Grant time-boxed consent for support impersonation (≤ 4 h).",
  schema: { body: GrantConsentBody, response: ConsentSummary },
  handler: async (ctx, input) => {
    ctx.reply.code(201);
    return grantConsent(ctx, input.body);
  },
});

const consentStatusRoute = defineRoute({
  method: "GET",
  url: "/impersonation/consent",
  module: "impersonation",
  permission: "users.manage",
  rateClass: "read",
  summary: "Read the current support-impersonation consent grant.",
  schema: { response: ConsentStatusResponse },
  handler: async (ctx) => consentStatus(ctx),
});

const revokeConsentRoute = defineRoute({
  method: "POST",
  url: "/impersonation/consent/revoke",
  module: "impersonation",
  permission: "users.manage",
  rateClass: "write",
  summary: "Revoke consent and end any live impersonation sessions.",
  schema: { response: ConsentStatusResponse },
  handler: async (ctx) => revokeConsent(ctx),
});

const startImpersonationRoute = defineRoute({
  method: "POST",
  url: "/impersonation/sessions",
  module: "impersonation",
  permission: "platform.impersonate",
  rateClass: "write",
  summary: "Platform staff: start an impersonation session against active consent.",
  schema: { body: StartImpersonationBody, response: StartImpersonationResponse },
  handler: async (ctx, input) => {
    ctx.reply.code(201);
    return startImpersonation(ctx, input.body);
  },
});

const endImpersonationRoute = defineRoute({
  method: "POST",
  url: "/impersonation/sessions/end",
  module: "impersonation",
  permission: "platform.impersonate",
  rateClass: "write",
  summary: "Platform staff: end the caller's live impersonation session(s).",
  schema: { response: EndImpersonationResponse },
  handler: async (ctx) => endImpersonation(ctx),
});

const impersonationStatusRoute = defineRoute({
  method: "GET",
  url: "/impersonation/status",
  module: "impersonation",
  permission: "access.me.read",
  rateClass: "read",
  summary: "The active impersonation on the current request (for the UI banner).",
  schema: { response: ImpersonationStatusResponse },
  handler: async (ctx) => impersonationStatus(ctx),
});

export const impersonationRoutes: AnyRouteDef[] = [
  grantConsentRoute,
  consentStatusRoute,
  revokeConsentRoute,
  startImpersonationRoute,
  endImpersonationRoute,
  impersonationStatusRoute,
] as AnyRouteDef[];
