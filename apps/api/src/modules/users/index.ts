/**
 * The `users` module (T12) — staff administration: listing, email invitations,
 * role and location-scope edits, activation state, 2FA reset and POS PIN. The
 * privilege-escalation guard and all audit writes live in the service; other
 * modules must not reach into the invitation / PIN tables directly.
 */

export { usersRoutes } from "./routes.js";
export { INVITE_TTL_DAYS, pendingInvitationLocations } from "./service.js";
