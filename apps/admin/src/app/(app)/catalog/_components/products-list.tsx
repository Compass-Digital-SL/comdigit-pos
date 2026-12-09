"use client";

import type { Category, Product } from "@comdigit/contracts";

interface ListProductsResponse {
  products: Product[];
  total: number;
}
interface SearchResponse {
  results: { id: string; sku: string; name: string; rank: number }[];
}

import { useApiClient, useApiQuery, useQueryClient } from "@comdigit/sdk/react";
import {
  Button,
  type ColumnDef,
  DataTable,
  Input,
  useRegisterCommand,
  useToast,
} from "@comdigit/ui";
import { useRouter } from "next/navigation";
import { useTranslations } from "next-intl";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { problemMessage } from "../../../../lib/problem";

const PAGE_SIZE = 200;

/** A product row for the table (search results carry only id/sku/name). */
interface ProductRow {
  id: string;
  sku: string;
  name: string;
  categoryId?: string | null;
  archivedAt?: string | null;
}

/**
 * The products list: a virtualised, searchable table with a category filter, an
 * archived toggle and bulk archive / move-to-category. Text search hits the
 * indexed server-side endpoint (T13, p95 ≤ 50 ms) so filtering stays well inside
 * the ≤ 200 ms budget even over 100k products; browsing without a query pages
 * through the catalogue and the list is virtualised. `/` focuses search, `N`
 * creates a product (also a `Ctrl+K` command).
 */
export function ProductsList() {
  const t = useTranslations();
  const router = useRouter();
  const { toast } = useToast();
  const client = useApiClient();
  const qc = useQueryClient();

  const [queryText, setQueryText] = useState("");
  const [debounced, setDebounced] = useState("");
  const [categoryId, setCategoryId] = useState("");
  const [includeArchived, setIncludeArchived] = useState(false);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [pages, setPages] = useState<Product[]>([]);
  const [offset, setOffset] = useState(0);
  const [loadingMore, setLoadingMore] = useState(false);
  const [total, setTotal] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);

  // Debounce the search box.
  useEffect(() => {
    const id = setTimeout(() => setDebounced(queryText.trim()), 200);
    return () => clearTimeout(id);
  }, [queryText]);

  const newProduct = useCallback(() => router.push("/catalog/products/new"), [router]);
  const focusSearch = useCallback(() => searchRef.current?.focus(), []);

  useRegisterCommand(
    {
      id: "catalog.product.new",
      label: t("catalog.products.new"),
      group: "Catalog",
      keywords: ["new", "product", "add"],
      hotkey: "n",
      run: newProduct,
    },
    [newProduct, t],
  );
  useRegisterCommand(
    {
      id: "catalog.product.search",
      label: t("catalog.common.search"),
      group: "Catalog",
      keywords: ["search", "find", "product"],
      hotkey: "/",
      run: focusSearch,
    },
    [focusSearch, t],
  );

  const categoriesQuery = useApiQuery<{ categories: Category[] }>({ path: "/catalog/categories" });
  const categories = categoriesQuery.data?.categories ?? [];
  const categoryName = useMemo(() => {
    const map = new Map<string, string>();
    for (const c of categories) map.set(c.id, c.name);
    return map;
  }, [categories]);

  // Browse mode: first page via React Query (keeps it cached + refetchable).
  const firstPage = useApiQuery<ListProductsResponse>(
    { path: "/catalog/products", query: { limit: PAGE_SIZE, offset: 0, includeArchived } },
    { enabled: debounced === "" },
  );
  useEffect(() => {
    if (firstPage.data) {
      setPages(firstPage.data.products);
      setOffset(firstPage.data.products.length);
      setTotal(firstPage.data.total);
    }
  }, [firstPage.data]);

  // Search mode: indexed server search.
  const search = useApiQuery<SearchResponse>(
    { path: "/catalog/search", query: { q: debounced, limit: 100 } },
    { enabled: debounced !== "" },
  );

  const loadMore = useCallback(async () => {
    setLoadingMore(true);
    try {
      const data = await client.get<ListProductsResponse>("/catalog/products", {
        query: { limit: PAGE_SIZE, offset, includeArchived },
      });
      setPages((prev) => [...prev, ...data.products]);
      setOffset((prev) => prev + data.products.length);
      setTotal(data.total);
    } finally {
      setLoadingMore(false);
    }
  }, [client, offset, includeArchived]);

  const searching = debounced !== "";
  const rows: ProductRow[] = useMemo(() => {
    if (searching) {
      return (search.data?.results ?? []).map((r) => ({ id: r.id, sku: r.sku, name: r.name }));
    }
    // Client-side category filter over the loaded (virtualised) set.
    return pages
      .filter((p) => (categoryId ? p.categoryId === categoryId : true))
      .map((p) => ({
        id: p.id,
        sku: p.sku,
        name: p.name,
        categoryId: p.categoryId,
        archivedAt: p.archivedAt,
      }));
  }, [searching, search.data, pages, categoryId]);

  const allSelected = rows.length > 0 && rows.every((r) => selected.has(r.id));
  const toggleAll = () => setSelected(allSelected ? new Set() : new Set(rows.map((r) => r.id)));
  const toggleOne = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });

  const refresh = useCallback(() => {
    setSelected(new Set());
    void qc.invalidateQueries({ queryKey: ["/catalog/products"] });
  }, [qc]);

  async function bulkArchive() {
    const ids = [...selected];
    try {
      await Promise.all(
        ids.map((id) => client.delete(`/catalog/products/{id}`, { params: { id } })),
      );
      toast({ description: t("catalog.common.archivedToast") });
      refresh();
    } catch (error) {
      toast({ variant: "danger", description: problemMessage(error, t("admin.error.generic")) });
    }
  }

  async function bulkCategory(targetCategoryId: string) {
    if (!targetCategoryId) return;
    const ids = [...selected];
    try {
      await Promise.all(
        ids.map((id) =>
          client.patch(`/catalog/products/{id}`, {
            params: { id },
            body: { categoryId: targetCategoryId },
          }),
        ),
      );
      toast({ description: t("catalog.common.saved") });
      refresh();
    } catch (error) {
      toast({ variant: "danger", description: problemMessage(error, t("admin.error.generic")) });
    }
  }

  const columns: ColumnDef<ProductRow, unknown>[] = [
    {
      id: "select",
      header: () => (
        <input
          type="checkbox"
          aria-label={t("catalog.common.selectAll")}
          checked={allSelected}
          onChange={toggleAll}
          className="size-4"
        />
      ),
      cell: ({ row }) => (
        <input
          type="checkbox"
          aria-label={row.original.sku}
          checked={selected.has(row.original.id)}
          onChange={() => toggleOne(row.original.id)}
          onClick={(e) => e.stopPropagation()}
          className="size-4"
        />
      ),
    },
    { accessorKey: "name", header: () => t("catalog.common.name") },
    { accessorKey: "sku", header: () => t("catalog.products.sku") },
    {
      id: "category",
      header: () => t("catalog.products.category"),
      cell: ({ row }) =>
        row.original.categoryId ? (categoryName.get(row.original.categoryId) ?? "") : "",
    },
    {
      id: "archived",
      header: () => t("catalog.common.archived"),
      cell: ({ row }) => (row.original.archivedAt ? "✓" : ""),
    },
  ];

  const hasMore = !searching && pages.length < total;

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center gap-2">
        <h2 className="mr-auto text-lg font-semibold">{t("catalog.products.title")}</h2>
        <Button type="button" onClick={newProduct} data-testid="new-product">
          {t("catalog.products.new")}
        </Button>
      </div>

      <div className="mb-3 flex flex-wrap items-center gap-2">
        <Input
          ref={searchRef}
          type="search"
          value={queryText}
          onChange={(e) => setQueryText(e.target.value)}
          placeholder={t("catalog.common.searchPlaceholder")}
          aria-label={t("catalog.common.search")}
          className="max-w-xs"
          data-testid="product-search"
        />
        <select
          value={categoryId}
          onChange={(e) => setCategoryId(e.target.value)}
          aria-label={t("catalog.products.category")}
          disabled={searching}
          className="h-10 rounded-md border border-input bg-background px-3 text-sm"
        >
          <option value="">{t("catalog.products.filterCategory")}</option>
          {categories.map((c: Category) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={includeArchived}
            onChange={(e) => setIncludeArchived(e.target.checked)}
            className="size-4"
          />
          {t("catalog.common.showArchived")}
        </label>
      </div>

      {selected.size > 0 && (
        <div className="mb-3 flex flex-wrap items-center gap-2 rounded-md bg-muted px-3 py-2 text-sm">
          <span>{t("catalog.common.selected", { count: selected.size })}</span>
          <Button type="button" variant="outline" size="sm" onClick={bulkArchive}>
            {t("catalog.products.bulkArchive")}
          </Button>
          <select
            aria-label={t("catalog.products.bulkCategory")}
            defaultValue=""
            onChange={(e) => void bulkCategory(e.target.value)}
            className="h-8 rounded-md border border-input bg-background px-2 text-sm"
          >
            <option value="">{t("catalog.products.bulkCategory")}</option>
            {categories.map((c: Category) => (
              <option key={c.id} value={c.id}>
                {c.name}
              </option>
            ))}
          </select>
        </div>
      )}

      <DataTable
        columns={columns}
        data={rows}
        isLoading={searching ? search.isLoading : firstPage.isLoading}
        emptyMessage={t("catalog.products.empty")}
        maxHeight={560}
        onRowActivate={(row) => router.push(`/catalog/products/${row.id}`)}
      />

      <div className="mt-3 flex items-center gap-3 text-sm text-muted-foreground">
        {!searching && <span>{t("catalog.products.count", { count: total })}</span>}
        {hasMore && (
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={loadingMore}
            onClick={loadMore}
          >
            {loadingMore ? t("catalog.common.loading") : t("catalog.products.loadMore")}
          </Button>
        )}
      </div>
    </section>
  );
}
