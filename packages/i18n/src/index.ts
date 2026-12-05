/**
 * @comdigit/i18n
 * Message catalogs (en; si/ta later).
 *
 * The real catalog machinery starts here (T07): user-facing strings live in a
 * per-locale catalog and are resolved with {@link t}, so no task hard-codes a
 * user-facing string (CLAUDE.md). The first consumer is the identity email
 * templates (apps/api). Sinhala/Tamil catalogs are added in a later task.
 */
export const packageName = "@comdigit/i18n";

export function describe(): string {
  return packageName;
}

export type Locale = "en";
export const DEFAULT_LOCALE: Locale = "en";

/** Message catalog: a flat map of message key → template with `{name}` slots. */
export type Catalog = Record<string, string>;

const en = {
  "email.verify.subject": "Confirm your {appName} email",
  "email.verify.heading": "Confirm your email",
  "email.verify.body":
    "Hi {name}, confirm your email address to activate your {appName} account. This link expires in {minutes} minutes.",
  "email.verify.action": "Confirm email",
  "email.reset.subject": "Reset your {appName} password",
  "email.reset.heading": "Reset your password",
  "email.reset.body":
    "Hi {name}, we received a request to reset your {appName} password. This link expires in {minutes} minutes. If you did not request this, you can ignore this email.",
  "email.reset.action": "Reset password",
  "email.footer": "This is an automated message from {appName}. Please do not reply.",
} satisfies Catalog;

const catalogs: Record<Locale, Catalog> = { en };

/**
 * Resolve a message key for a locale, interpolating `{name}` placeholders from
 * `vars`. Falls back to the default locale, then to the raw key, so a missing
 * translation degrades visibly rather than throwing. A placeholder with no
 * matching var is left untouched.
 */
export function t(
  key: string,
  vars: Record<string, string | number> = {},
  locale: Locale = DEFAULT_LOCALE,
): string {
  const catalog = catalogs[locale] ?? catalogs[DEFAULT_LOCALE];
  const template = catalog[key] ?? catalogs[DEFAULT_LOCALE][key] ?? key;
  return template.replace(/\{(\w+)\}/g, (match, name: string) =>
    name in vars ? String(vars[name]) : match,
  );
}

/** Whether a message key exists in the given locale (or the default). */
export function hasMessage(key: string, locale: Locale = DEFAULT_LOCALE): boolean {
  const catalog = catalogs[locale] ?? catalogs[DEFAULT_LOCALE];
  return key in catalog || key in catalogs[DEFAULT_LOCALE];
}
