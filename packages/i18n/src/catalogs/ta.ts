import type { Catalog } from "../types.js";

/**
 * Tamil catalogue — scaffolding (T11). Translation is a later task; every key
 * not defined here falls back to {@link ./en.ts}. A few high-visibility strings
 * are seeded to prove the fallback and interpolation paths end to end.
 */
export const ta = {
  "admin.signin.submit": "உள்நுழைக",
  "admin.nav.dashboard": "கட்டுப்பாட்டு பலகை",
  "admin.users.title": "பயனர்கள்",
  "admin.roles.title": "பாத்திரங்கள்",
  "admin.audit.title": "தணிக்கை பதிவு",
  "admin.support.title": "ஆதரவு அணுகல்",
  "ui.command.empty": "முடிவுகள் இல்லை.",
} satisfies Catalog;
