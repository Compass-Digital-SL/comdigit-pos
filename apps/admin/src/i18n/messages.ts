import { catalogs, DEFAULT_LOCALE, type Locale } from "@comdigit/i18n";

/**
 * next-intl resolves keys through a nested object (dots are namespace
 * separators), while `@comdigit/i18n` stores a flat, dot-namespaced catalogue.
 * {@link unflatten} bridges the two. A non-default locale is layered over `en`
 * so partial catalogues (si/ta) still resolve every key.
 */
export function unflatten(flat: Record<string, string>): Record<string, unknown> {
  const root: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(flat)) {
    const parts = key.split(".");
    let node = root;
    for (let i = 0; i < parts.length - 1; i++) {
      const part = parts[i] as string;
      const next = node[part];
      if (typeof next !== "object" || next === null) {
        node[part] = {};
      }
      node = node[part] as Record<string, unknown>;
    }
    node[parts[parts.length - 1] as string] = value;
  }
  return root;
}

/** The complete, nested message tree for a locale (missing keys filled from `en`). */
export function messagesFor(locale: Locale): Record<string, unknown> {
  const merged = { ...catalogs[DEFAULT_LOCALE], ...catalogs[locale] };
  return unflatten(merged);
}
