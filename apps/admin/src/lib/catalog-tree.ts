import type { Category } from "@comdigit/contracts";

/** A category plus its depth in the tree, for an indented list. */
export type CategoryRow = Category & { depth: number };

/**
 * Flatten a category forest into depth-first order, tagging each row with its
 * depth so the list can indent it. Siblings are ordered by `sortOrder` then
 * name; any orphan (its parent archived or missing) still appears at the root,
 * so no category is ever hidden.
 */
export function toTreeOrder(categories: Category[]): CategoryRow[] {
  const byParent = new Map<string | null, Category[]>();
  for (const c of categories) {
    const bucket = byParent.get(c.parentId) ?? [];
    bucket.push(c);
    byParent.set(c.parentId, bucket);
  }
  for (const bucket of byParent.values()) {
    bucket.sort((a, b) => a.sortOrder - b.sortOrder || a.name.localeCompare(b.name));
  }
  const out: CategoryRow[] = [];
  const walk = (parentId: string | null, depth: number) => {
    for (const c of byParent.get(parentId) ?? []) {
      out.push({ ...c, depth });
      walk(c.id, depth + 1);
    }
  };
  walk(null, 0);
  const seen = new Set(out.map((c) => c.id));
  for (const c of categories) if (!seen.has(c.id)) out.push({ ...c, depth: 0 });
  return out;
}
