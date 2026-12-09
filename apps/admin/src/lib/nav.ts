import type { CapabilitiesResponse } from "@comdigit/contracts";

/**
 * The admin shell's primary navigation, declared once and filtered against the
 * caller's capabilities (CLAUDE.md §3: "Feature availability is checked in …
 * API route guard, UI navigation, POS feature registry. All read from
 * packages/modules and the signed licence."). An item appears only when its
 * module is enabled/licensed for the tenant and the member holds its permission
 * (a platform admin holds every permission). Feature pages themselves are out of
 * scope for T11b — these route to placeholders under the app shell.
 */
export interface NavSpecItem {
  id: string;
  /** i18n key for the label (resolved by the caller). */
  labelKey: string;
  href: string;
  /** Enabled-module gate; omitted = always available (e.g. the dashboard). */
  module?: string;
  /** Permission gate; omitted = no permission required beyond being signed in. */
  permission?: string;
}

/** The canonical nav order. Labels resolve through `admin.nav.*`. */
export const NAV_SPEC: readonly NavSpecItem[] = [
  { id: "dashboard", labelKey: "admin.nav.dashboard", href: "/dashboard" },
  { id: "catalog", labelKey: "admin.nav.catalog", href: "/catalog", module: "catalog" },
  { id: "inventory", labelKey: "admin.nav.inventory", href: "/inventory", module: "inventory" },
  { id: "sales", labelKey: "admin.nav.sales", href: "/sales", module: "pos-core" },
  { id: "customers", labelKey: "admin.nav.customers", href: "/customers", module: "customers" },
  { id: "reports", labelKey: "admin.nav.reports", href: "/reports", module: "advanced-reports" },
  {
    id: "data",
    labelKey: "admin.nav.data",
    href: "/data",
    module: "data",
    permission: "data.export",
  },
  {
    id: "settings",
    labelKey: "admin.nav.settings",
    href: "/settings",
    module: "settings",
    permission: "settings.read",
  },
] as const;

export interface ResolvedNavItem {
  id: string;
  label: string;
  href: string;
}

/** True when the capabilities permit the given nav spec item to be shown. */
export function isNavItemVisible(item: NavSpecItem, caps: CapabilitiesResponse): boolean {
  if (item.module && !caps.modules.includes(item.module)) return false;
  if (item.permission && !caps.isPlatformAdmin && !caps.permissions.includes(item.permission)) {
    return false;
  }
  return true;
}

/**
 * Build the visible nav items for a member. `label` resolves an i18n key to a
 * string (e.g. next-intl's `t`), keeping this function pure and testable.
 */
export function buildNavItems(
  caps: CapabilitiesResponse,
  label: (key: string) => string,
): ResolvedNavItem[] {
  return NAV_SPEC.filter((item) => isNavItemVisible(item, caps)).map((item) => ({
    id: item.id,
    label: label(item.labelKey),
    href: item.href,
  }));
}
