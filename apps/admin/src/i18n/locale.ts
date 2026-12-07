import { DEFAULT_LOCALE, LOCALES, type Locale } from "@comdigit/i18n";

/** The cookie the language switcher sets; read server-side by next-intl. */
export const LOCALE_COOKIE = "comdigit-locale";

/** Narrow an arbitrary string to a supported {@link Locale}, else the default. */
export function resolveLocale(value: string | undefined | null): Locale {
  return LOCALES.includes(value as Locale) ? (value as Locale) : DEFAULT_LOCALE;
}
