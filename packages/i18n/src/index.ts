/**
 * @comdigit/i18n
 * Message catalogs (en complete; si/ta scaffolding).
 *
 * User-facing strings live in a per-locale catalog and are resolved with
 * {@link t}, so no task hard-codes a user-facing string (CLAUDE.md). The first
 * consumer was the identity email templates (apps/api, T07); from T11 the design
 * system (`packages/ui`) resolves its component strings here too. The flat,
 * dot-namespaced shape is consumed directly by {@link t} and, from T11b, by
 * next-intl in the Next.js admin shell (see {@link catalogs}).
 */
import { en } from "./catalogs/en.js";
import { si } from "./catalogs/si.js";
import { ta } from "./catalogs/ta.js";
import { type Catalog, DEFAULT_LOCALE, type Locale } from "./types.js";

export const packageName = "@comdigit/i18n";

export function describe(): string {
  return packageName;
}

export {
  type Catalog,
  DEFAULT_LOCALE,
  LOCALE_LABELS,
  LOCALES,
  type Locale,
} from "./types.js";

/** All catalogs, keyed by locale. `en` is the complete source; others are partial. */
export const catalogs: Record<Locale, Catalog> = { en, si, ta };

/** A message key known to the `en` catalogue. */
export type MessageKey = keyof typeof en;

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
