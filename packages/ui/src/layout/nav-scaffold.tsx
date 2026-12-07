import type { ReactNode } from "react";
import { useRovingList } from "../hotkeys/use-arrow-nav.js";
import { cn } from "../lib/cn.js";
import { useMinBreakpoint } from "./use-breakpoint.js";

export interface NavItem {
  id: string;
  label: string;
  /** Optional leading icon. */
  icon?: ReactNode;
  onSelect?: () => void;
  href?: string;
}

export interface NavScaffoldProps {
  items: NavItem[];
  activeId?: string;
  /** Accessible label for the nav landmark. */
  label: string;
  className?: string;
}

/**
 * Responsive navigation primitive: a vertical **sidebar** from tablet up and a
 * **bottom nav** on phone (CLAUDE.md §3). One Tab stop with arrow-key roving
 * between items (vertical in the sidebar, horizontal in the bottom bar), so it
 * is fully keyboard-operable. This is the navigation layout primitive; the admin
 * shell that fills it with capability-driven items lands in T11b.
 */
export function NavScaffold({ items, activeId, label, className }: NavScaffoldProps) {
  const isSidebar = useMinBreakpoint("tablet");
  const roving = useRovingList(items.length, {
    orientation: isSidebar ? "vertical" : "horizontal",
    initialIndex: Math.max(
      0,
      items.findIndex((i) => i.id === activeId),
    ),
  });

  return (
    <nav
      aria-label={label}
      className={cn(
        isSidebar
          ? "flex h-full w-56 flex-col gap-1 border-r border-border bg-card p-2"
          : "fixed inset-x-0 bottom-0 z-10 flex items-stretch justify-around border-t border-border bg-card",
        className,
      )}
    >
      <ul
        {...roving.containerProps}
        className={cn("contents", isSidebar ? "" : "flex w-full justify-around")}
      >
        {items.map((item, index) => {
          const active = item.id === activeId;
          const itemProps = roving.getItemProps(index);
          const content = (
            <>
              {item.icon && <span aria-hidden="true">{item.icon}</span>}
              <span className={isSidebar ? "" : "text-xs"}>{item.label}</span>
            </>
          );
          const base = cn(
            "flex items-center gap-2 rounded-md outline-none transition-colors",
            "focus-visible:ring-2 focus-visible:ring-ring",
            active
              ? "bg-muted font-medium text-foreground"
              : "text-muted-foreground hover:bg-muted/60",
            isSidebar
              ? "px-3 py-2 text-sm"
              : "min-h-14 flex-1 flex-col justify-center py-2 text-center",
          );
          return (
            <li key={item.id} className={isSidebar ? "" : "flex-1"}>
              {item.href ? (
                <a
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={base}
                  tabIndex={itemProps.tabIndex}
                  ref={itemProps.ref as (el: HTMLAnchorElement | null) => void}
                  data-active={itemProps["data-active"]}
                  onClick={item.onSelect}
                >
                  {content}
                </a>
              ) : (
                <button
                  type="button"
                  aria-current={active ? "page" : undefined}
                  className={cn(base, "w-full")}
                  tabIndex={itemProps.tabIndex}
                  ref={itemProps.ref as (el: HTMLButtonElement | null) => void}
                  data-active={itemProps["data-active"]}
                  onClick={item.onSelect}
                >
                  {content}
                </button>
              )}
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
