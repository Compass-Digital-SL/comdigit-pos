import type { Category } from "@comdigit/contracts";
import { describe, expect, it } from "vitest";
import { toTreeOrder } from "./catalog-tree";

function cat(partial: Partial<Category> & Pick<Category, "id">): Category {
  return {
    id: partial.id,
    parentId: partial.parentId ?? null,
    code: partial.code ?? partial.id,
    name: partial.name ?? partial.id,
    isMedicine: partial.isMedicine ?? false,
    sortOrder: partial.sortOrder ?? 0,
    archivedAt: partial.archivedAt ?? null,
  };
}

describe("toTreeOrder", () => {
  it("orders depth-first with a depth per row", () => {
    const rows = toTreeOrder([
      cat({ id: "a" }),
      cat({ id: "a1", parentId: "a" }),
      cat({ id: "a1x", parentId: "a1" }),
      cat({ id: "b" }),
    ]);
    expect(rows.map((r) => [r.id, r.depth])).toEqual([
      ["a", 0],
      ["a1", 1],
      ["a1x", 2],
      ["b", 0],
    ]);
  });

  it("orders siblings by sortOrder then name", () => {
    const rows = toTreeOrder([
      cat({ id: "z", sortOrder: 1 }),
      cat({ id: "y", sortOrder: 0, name: "Y" }),
      cat({ id: "x", sortOrder: 0, name: "X" }),
    ]);
    expect(rows.map((r) => r.id)).toEqual(["x", "y", "z"]);
  });

  it("still shows an orphan whose parent is missing", () => {
    const rows = toTreeOrder([cat({ id: "orphan", parentId: "gone" })]);
    expect(rows.map((r) => [r.id, r.depth])).toEqual([["orphan", 0]]);
  });
});
