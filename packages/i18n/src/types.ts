/** Supported locales. `en` is complete; `si` (Sinhala) and `ta` (Tamil) are scaffolded. */
export type Locale = "en" | "si" | "ta";

export const DEFAULT_LOCALE: Locale = "en";

/** The locales the platform ships, in display order. */
export const LOCALES: readonly Locale[] = ["en", "si", "ta"] as const;

/** Human-readable (endonym) label per locale, for a language switcher. */
export const LOCALE_LABELS: Record<Locale, string> = {
  en: "English",
  si: "සිංහල",
  ta: "தமிழ்",
};

/**
 * A message catalogue: a flat map of dot-namespaced key → template with `{name}`
 * slots. A non-default locale may be partial; missing keys fall back to `en`.
 */
export type Catalog = Record<string, string>;
