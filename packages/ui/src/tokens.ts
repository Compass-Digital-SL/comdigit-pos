/**
 * Design tokens exposed to TypeScript. The visual values live as CSS custom
 * properties in `styles/tokens.css` (consumed by Tailwind v4's `@theme`); these
 * constants are the few tokens that logic needs — breakpoints for the
 * responsive hooks and the stacking order for overlays.
 */

/**
 * Responsive breakpoints (min-width, px). The platform designs for three
 * layouts: **phone** (360 px), **tablet** and **desktop** (CLAUDE.md §3).
 */
export const BREAKPOINTS = {
  phone: 360,
  tablet: 768,
  desktop: 1024,
} as const;

export type Breakpoint = keyof typeof BREAKPOINTS;

/** The breakpoints in ascending order. */
export const BREAKPOINT_ORDER: readonly Breakpoint[] = ["phone", "tablet", "desktop"] as const;

/** Stacking order for overlays, so dialogs sit above toasts above the shell. */
export const Z_INDEX = {
  base: 0,
  nav: 10,
  dropdown: 20,
  overlay: 30,
  dialog: 40,
  toast: 50,
} as const;
