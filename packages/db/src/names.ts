/**
 * Customer slugs become SQL identifiers (database and role names), so they are
 * validated against a strict allowlist before ever being interpolated into DDL.
 * This is the single chokepoint that makes identifier interpolation safe.
 */

const SLUG_RE = /^[a-z][a-z0-9_]{1,30}$/;

export function assertSlug(slug: string): void {
  if (!SLUG_RE.test(slug)) {
    throw new Error(
      `Invalid customer slug ${JSON.stringify(slug)}: must match ${SLUG_RE} ` +
        "(lowercase letter first; letters, digits and underscores; 2–31 chars).",
    );
  }
}

function named(slug: string, prefix: string): string {
  assertSlug(slug);
  return `${prefix}_${slug}`;
}

export const dbName = (slug: string) => named(slug, "db");
export const migratorRole = (slug: string) => named(slug, "migrator");
export const appRole = (slug: string) => named(slug, "app");
export const readonlyRole = (slug: string) => named(slug, "readonly");

/** Double-quote a pre-validated identifier for use in DDL. */
export const quoteIdent = (ident: string) => `"${ident.replace(/"/g, '""')}"`;
