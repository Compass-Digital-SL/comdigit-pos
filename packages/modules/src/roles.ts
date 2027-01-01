/**
 * System roles (T09, MASTER-PLAN §5; ADR-0009 "admins assign roles"). Seven
 * built-in roles ship with every tenant; customers may also define custom roles
 * (same shape, stored per tenant). A role grants a set of permission keys and a
 * discount ceiling; the Owner role is the super-role and receives every
 * assignable permission.
 *
 * Discount limits are expressed in **parts-per-million** (CLAUDE.md: rates are
 * ppm integers), so 100% = 1_000_000 and 5% = 50_000. They feed the core
 * `discountExceedsLimit` hook (T09) that T14's pricing engine calls to decide
 * when a line/order discount needs a manager override. An amount ceiling
 * (`maxLineAmountMinor`) is reserved for T14 and left `null` here.
 */

import { assignablePermissionKeys } from "./permissions.js";

export type SystemRoleKey =
  | "owner"
  | "admin"
  | "manager"
  | "cashier"
  | "stock_keeper"
  | "accountant"
  | "pharmacist";

/** A role's discount ceiling (ppm of the price). */
export interface DiscountLimits {
  /** Max line discount, ppm (0 = may not discount a line). */
  maxLinePpm: number;
  /** Max order discount, ppm. */
  maxOrderPpm: number;
  /** Reserved (T14): absolute per-line cap in minor units. */
  maxLineAmountMinor: bigint | null;
}

export interface SystemRole {
  key: SystemRoleKey;
  name: string;
  description: string;
  /** Assignable permission keys this role grants. The Owner uses `"*"`. */
  permissions: readonly string[] | "*";
  discountLimits: DiscountLimits;
}

const PCT = (percent: number): number => Math.round(percent * 10_000); // percent → ppm
const UNLIMITED: DiscountLimits = {
  maxLinePpm: 1_000_000,
  maxOrderPpm: 1_000_000,
  maxLineAmountMinor: null,
};
const NONE: DiscountLimits = { maxLinePpm: 0, maxOrderPpm: 0, maxLineAmountMinor: null };

export const SYSTEM_ROLES: readonly SystemRole[] = [
  {
    key: "owner",
    name: "Owner",
    description: "Full access to everything in the tenant.",
    permissions: "*",
    discountLimits: UNLIMITED,
  },
  {
    key: "admin",
    name: "Admin",
    description: "Administers users, roles, settings and all operations.",
    permissions: assignablePermissionKeys(),
    discountLimits: UNLIMITED,
  },
  {
    key: "manager",
    name: "Manager",
    description: "Supervises the shop floor and authorises overrides.",
    permissions: [
      "sales.sell",
      "sales.quote",
      "sales.void",
      "sales.reverse",
      "sales.refund",
      "price.override",
      "discount.line",
      "discount.order",
      "shift.open",
      "shift.read",
      "cash.no_sale",
      "cash.movement",
      "cash.reconcile",
      "credit.manage",
      "credit.over_limit",
      "loyalty.view",
      "loyalty.adjust",
      "catalog.read",
      "catalog.manage",
      "inventory.read",
      "inventory.manage",
      "inventory.approve_variance",
      "purchasing.manage",
      "reports.view",
      "customers.read",
      "customers.manage",
      "data.import",
      "data.export",
      "tenancy.location.read",
      "tenancy.terminal.read",
      "sync.devices.manage",
      "sync.quarantine.manage",
      "sync.health.read",
    ],
    discountLimits: { maxLinePpm: PCT(50), maxOrderPpm: PCT(25), maxLineAmountMinor: null },
  },
  {
    key: "cashier",
    name: "Cashier",
    description: "Sells at the till within tight discount limits.",
    permissions: [
      "sales.sell",
      "sales.quote",
      "shift.open",
      "discount.line",
      "loyalty.view",
      "catalog.read",
      "customers.read",
      "tenancy.location.read",
      "tenancy.terminal.read",
    ],
    discountLimits: { maxLinePpm: PCT(5), maxOrderPpm: 0, maxLineAmountMinor: null },
  },
  {
    key: "stock_keeper",
    name: "Stock Keeper",
    description: "Manages stock, transfers, stock-takes and purchasing.",
    permissions: [
      "catalog.read",
      "inventory.read",
      "inventory.manage",
      "purchasing.manage",
      "tenancy.location.read",
      "tenancy.terminal.read",
    ],
    discountLimits: NONE,
  },
  {
    key: "accountant",
    name: "Accountant",
    description: "Reconciles cash, manages credit and reads reports.",
    permissions: [
      "reports.view",
      "shift.read",
      "cash.reconcile",
      "credit.manage",
      "customers.read",
      "tenancy.location.read",
    ],
    discountLimits: NONE,
  },
  {
    key: "pharmacist",
    name: "Pharmacist",
    description: "Dispenses prescriptions and sells within limits.",
    permissions: [
      "sales.sell",
      "sales.quote",
      "shift.open",
      "discount.line",
      "pharmacy.dispense_rx",
      "catalog.read",
      "inventory.read",
      "customers.read",
      "loyalty.view",
      "tenancy.location.read",
      "tenancy.terminal.read",
    ],
    discountLimits: { maxLinePpm: PCT(5), maxOrderPpm: 0, maxLineAmountMinor: null },
  },
] as const;

const ROLE_BY_KEY: ReadonlyMap<string, SystemRole> = new Map(SYSTEM_ROLES.map((r) => [r.key, r]));

export function isSystemRoleKey(key: string): key is SystemRoleKey {
  return ROLE_BY_KEY.has(key);
}

export function systemRole(key: string): SystemRole | undefined {
  return ROLE_BY_KEY.get(key);
}

/** The concrete permission keys a system role grants (Owner's `"*"` expanded). */
export function systemRolePermissionKeys(key: SystemRoleKey): string[] {
  const role = ROLE_BY_KEY.get(key);
  if (!role) return [];
  return role.permissions === "*" ? assignablePermissionKeys() : [...role.permissions];
}
