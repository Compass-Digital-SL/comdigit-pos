/**
 * The `notifications` module (T07) — outbound email for now (verification,
 * password reset); SMS/push arrive later. Other modules talk to it only
 * through this barrel: the adapter interface, its factory, and message types.
 */
export * from "./email/index.js";
