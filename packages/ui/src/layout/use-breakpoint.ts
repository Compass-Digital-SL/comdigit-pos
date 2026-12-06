import { useSyncExternalStore } from "react";
import { BREAKPOINTS, type Breakpoint } from "../tokens.js";

/** SSR-safe media-query hook. Returns `false` on the server and first paint. */
export function useMediaQuery(query: string): boolean {
  return useSyncExternalStore(
    (callback) => {
      if (typeof window === "undefined" || !window.matchMedia) return () => {};
      const mql = window.matchMedia(query);
      mql.addEventListener("change", callback);
      return () => mql.removeEventListener("change", callback);
    },
    () => typeof window !== "undefined" && !!window.matchMedia && window.matchMedia(query).matches,
    () => false,
  );
}

/**
 * The current active breakpoint — the largest whose min-width is met. Drives the
 * phone/tablet/desktop layout switches (CLAUDE.md §3). Defaults to `phone` on the
 * server and first paint (mobile-first).
 */
export function useBreakpoint(): Breakpoint {
  const tablet = useMediaQuery(`(min-width: ${BREAKPOINTS.tablet}px)`);
  const desktop = useMediaQuery(`(min-width: ${BREAKPOINTS.desktop}px)`);
  if (desktop) return "desktop";
  if (tablet) return "tablet";
  return "phone";
}

/** True at or above the given breakpoint. */
export function useMinBreakpoint(breakpoint: Breakpoint): boolean {
  return useMediaQuery(`(min-width: ${BREAKPOINTS[breakpoint]}px)`);
}
