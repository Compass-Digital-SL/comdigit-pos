import { t } from "@comdigit/i18n";
import {
  type ColumnDef,
  flexRender,
  getCoreRowModel,
  type RowData,
  useReactTable,
} from "@tanstack/react-table";
import { useVirtualizer } from "@tanstack/react-virtual";
import { type KeyboardEvent, useRef, useState } from "react";
import { cn } from "../lib/cn.js";

export interface DataTableProps<T extends RowData> {
  columns: ColumnDef<T, unknown>[];
  data: T[];
  isLoading?: boolean;
  emptyMessage?: string;
  loadingMessage?: string;
  /** Row-height estimate for virtualization. */
  estimateRowHeight?: number;
  /** Scroll-area height. A fixed height is required for virtualization. */
  maxHeight?: number;
  /** Virtualise rows (default true). Turn off for small/static tables and tests. */
  virtualized?: boolean;
  /** Fired when a row is activated with Enter or a click. */
  onRowActivate?: (row: T) => void;
  className?: string;
}

/**
 * A paginated/virtualised data table (TanStack Table + Virtual). Long lists are
 * virtualised and keyboard-navigable — Arrow keys move the focused row, Enter
 * activates it (CLAUDE.md §3: keyboard-first, lists virtualised).
 */
export function DataTable<T extends RowData>({
  columns,
  data,
  isLoading = false,
  emptyMessage,
  loadingMessage,
  estimateRowHeight = 44,
  maxHeight = 480,
  virtualized = true,
  onRowActivate,
  className,
}: DataTableProps<T>): React.ReactNode {
  const table = useReactTable({ data, columns, getCoreRowModel: getCoreRowModel() });
  const rows = table.getRowModel().rows;
  const scrollRef = useRef<HTMLDivElement>(null);
  const [activeIndex, setActiveIndex] = useState(0);

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => estimateRowHeight,
    overscan: 8,
    enabled: virtualized,
  });

  const move = (delta: number) => {
    if (rows.length === 0) return;
    const next = Math.min(Math.max(activeIndex + delta, 0), rows.length - 1);
    setActiveIndex(next);
    if (virtualized) virtualizer.scrollToIndex(next);
    requestAnimationFrame(() => {
      scrollRef.current?.querySelector<HTMLElement>(`[data-row-index="${next}"]`)?.focus();
    });
  };

  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === "ArrowDown") {
      event.preventDefault();
      move(1);
    } else if (event.key === "ArrowUp") {
      event.preventDefault();
      move(-1);
    } else if (event.key === "Enter" && onRowActivate && rows[activeIndex]) {
      event.preventDefault();
      onRowActivate(rows[activeIndex].original);
    }
  };

  const virtualRows = virtualized ? virtualizer.getVirtualItems() : [];
  const totalSize = virtualized ? virtualizer.getTotalSize() : 0;
  const paddingTop = virtualRows.length > 0 ? (virtualRows[0]?.start ?? 0) : 0;
  const paddingBottom =
    virtualRows.length > 0 ? totalSize - (virtualRows[virtualRows.length - 1]?.end ?? 0) : 0;

  const renderedRows = virtualized ? virtualRows.map((v) => rows[v.index]) : rows;

  return (
    // biome-ignore lint/a11y/noStaticElementInteractions: scroll viewport is the grid's keyboard entry point for row navigation
    <div
      ref={scrollRef}
      // biome-ignore lint/a11y/noNoninteractiveTabindex: scroll viewport is the grid's keyboard entry point
      tabIndex={0}
      onKeyDown={onKeyDown}
      style={{ maxHeight, overflow: "auto" }}
      className={cn("relative w-full rounded-md border border-border", className)}
    >
      <table className="w-full border-collapse text-sm">
        <thead className="sticky top-0 z-10 bg-muted">
          {table.getHeaderGroups().map((group) => (
            <tr key={group.id}>
              {group.headers.map((header) => (
                <th
                  key={header.id}
                  className="px-3 py-2 text-left font-medium text-muted-foreground"
                  scope="col"
                >
                  {header.isPlaceholder
                    ? null
                    : flexRender(header.column.columnDef.header, header.getContext())}
                </th>
              ))}
            </tr>
          ))}
        </thead>
        <tbody>
          {isLoading && (
            <tr>
              <td colSpan={columns.length} className="px-3 py-6 text-center text-muted-foreground">
                {loadingMessage ?? t("ui.table.loading")}
              </td>
            </tr>
          )}
          {!isLoading && rows.length === 0 && (
            <tr>
              <td colSpan={columns.length} className="px-3 py-6 text-center text-muted-foreground">
                {emptyMessage ?? t("ui.table.empty")}
              </td>
            </tr>
          )}
          {!isLoading && paddingTop > 0 && <tr style={{ height: paddingTop }} />}
          {!isLoading &&
            renderedRows.map((row) => {
              if (!row) return null;
              return (
                <tr
                  key={row.id}
                  data-row-index={row.index}
                  tabIndex={row.index === activeIndex ? 0 : -1}
                  onClick={() => {
                    setActiveIndex(row.index);
                    onRowActivate?.(row.original);
                  }}
                  className={cn(
                    "border-t border-border outline-none",
                    "focus-visible:bg-muted data-[active=true]:bg-muted hover:bg-muted/60",
                    onRowActivate && "cursor-pointer",
                  )}
                  data-active={row.index === activeIndex}
                >
                  {row.getVisibleCells().map((cell) => (
                    <td key={cell.id} className="px-3 py-2">
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </td>
                  ))}
                </tr>
              );
            })}
          {!isLoading && paddingBottom > 0 && <tr style={{ height: paddingBottom }} />}
        </tbody>
      </table>
    </div>
  );
}

export type { ColumnDef } from "@tanstack/react-table";
