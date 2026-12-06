import type { Catalog } from "../types.js";

/**
 * Sinhala catalogue — scaffolding (T11). Translation is a later task; every key
 * not defined here falls back to {@link ./en.ts}. A few high-visibility strings
 * are seeded to prove the fallback and interpolation paths end to end.
 */
export const si = {
  "admin.signin.submit": "පිවිසෙන්න",
  "admin.nav.dashboard": "උපකරණ පුවරුව",
  "ui.command.empty": "ප්‍රතිඵල නැත.",
} satisfies Catalog;
