/**
 * The permission catalogue (T09, MASTER-PLAN §5; ADR-0016 "route registry with a
 * mandatory permission"). Permissions are namespaced `module.action` strings and
 * are the single source of truth for what a role may grant and what a route may
 * require. The API seeds these into each tenant's `role_permissions` rows and the
 * route-registry enumeration test asserts every route's `permission` is one of
 * these keys — so a typo'd or ungoverned permission cannot ship.
 *
 * Flags:
 *  - `sensitive`: performing the action writes to the append-only audit log
 *    (voids, reversals, refunds, overrides, discounts beyond limits, no-sale,
 *    credit over limit, loyalty adjust, user/role/settings changes, dispensing).
 *  - `selfService`: any authenticated tenant member passes the guard regardless
 *    of role (a user reading their own identity/permissions, or asking for an
 *    override token — the *approver's* permission is what authorises the token).
 *  - `assignable`: offered to custom roles and granted to the Owner role. Self
 *    and scaffold permissions are recognised (so routes may use them) but never
 *    assigned.
 */

/** The modules a permission can belong to. Kept as a string for forward-compat. */
export type PermissionModule =
  | "sales"
  | "price"
  | "discount"
  | "cash"
  | "credit"
  | "loyalty"
  | "pharmacy"
  | "catalog"
  | "inventory"
  | "purchasing"
  | "reports"
  | "customers"
  | "tenancy"
  | "users"
  | "roles"
  | "settings"
  | "audit"
  | "access"
  | "identity"
  | "data"
  | "platform"
  | "sync"
  | "example";

export interface Permission {
  /** Namespaced `module.action` key, e.g. `sales.void`. */
  key: string;
  module: PermissionModule;
  /** Short human label (English; i18n of UI labels is a UI concern, T12). */
  label: string;
  /** Performing this action is audited. */
  sensitive: boolean;
  /** Any authenticated member passes the guard (self-scoped / override request). */
  selfService: boolean;
  /** Offered to custom roles and granted to Owner. */
  assignable: boolean;
}

function perm(
  key: string,
  module: PermissionModule,
  label: string,
  opts: { sensitive?: boolean; selfService?: boolean; assignable?: boolean } = {},
): Permission {
  return {
    key,
    module,
    label,
    sensitive: opts.sensitive ?? false,
    selfService: opts.selfService ?? false,
    assignable: opts.assignable ?? true,
  };
}

/** The full catalogue. Add a permission here before a route may require it. */
export const PERMISSIONS: readonly Permission[] = [
  // Sales
  perm("sales.sell", "sales", "Ring up a sale"),
  perm("sales.read", "sales", "View sales, receipts and card tenders"),
  perm("sales.quote", "sales", "Create a quotation"),
  perm("sales.void", "sales", "Void a line or sale", { sensitive: true }),
  perm("sales.reverse", "sales", "Reverse a completed sale", { sensitive: true }),
  perm("sales.refund", "sales", "Refund a sale", { sensitive: true }),
  // Pricing & discounts
  perm("price.override", "price", "Override an item price", { sensitive: true }),
  perm("discount.line", "discount", "Apply a line discount", { sensitive: true }),
  perm("discount.order", "discount", "Apply an order discount", { sensitive: true }),
  // Cash
  perm("cash.no_sale", "cash", "Open the drawer with no sale", { sensitive: true }),
  perm("cash.movement", "cash", "Record a cash movement (pay-in / pay-out)", { sensitive: true }),
  perm("cash.reconcile", "cash", "Reconcile a shift / drawer"),
  // Shifts (T25). Opening and closing one's own till is a cashier task; reading
  // expected cash is not, or a blind count would mean nothing.
  perm("shift.open", "cash", "Open and close a shift"),
  perm("shift.read", "cash", "View shifts, X/Z reports and cash movements"),
  // Customer credit
  perm("credit.manage", "credit", "Manage customer credit accounts"),
  perm("credit.over_limit", "credit", "Authorise a sale over the credit limit", {
    sensitive: true,
  }),
  // Loyalty
  perm("loyalty.view", "loyalty", "View loyalty balances"),
  perm("loyalty.adjust", "loyalty", "Adjust loyalty points", { sensitive: true }),
  // Pharmacy
  perm("pharmacy.dispense_rx", "pharmacy", "Dispense a prescription", { sensitive: true }),
  // Catalog
  perm("catalog.read", "catalog", "View the catalogue"),
  perm("catalog.manage", "catalog", "Manage catalogue items and pricing"),
  // Inventory
  perm("inventory.read", "inventory", "View stock levels"),
  perm("inventory.manage", "inventory", "Adjust stock, transfers and stock-takes"),
  perm("inventory.approve_variance", "inventory", "Approve a stock-take variance", {
    sensitive: true,
  }),
  // Purchasing
  perm("purchasing.manage", "purchasing", "Manage purchasing, GRNs and supplier returns"),
  // Reports
  perm("reports.view", "reports", "View reports"),
  // Customers
  perm("customers.read", "customers", "View customers"),
  perm("customers.manage", "customers", "Manage customers"),
  // Organisation (tenancy)
  perm("tenancy.location.read", "tenancy", "View locations"),
  perm("tenancy.location.write", "tenancy", "Create and edit locations"),
  perm("tenancy.terminal.read", "tenancy", "View terminals"),
  perm("tenancy.terminal.write", "tenancy", "Create and edit terminals"),
  // Administration
  perm("users.manage", "users", "Manage staff users and memberships", { sensitive: true }),
  perm("roles.manage", "roles", "Manage roles and permissions", { sensitive: true }),
  perm("settings.read", "settings", "View settings, modules and licence"),
  perm("settings.manage", "settings", "Manage tenant settings and module enablement", {
    sensitive: true,
  }),
  // Licence install/replace is a Compass platform action: not assignable, so no
  // tenant role (Owner included) holds it — only a platform admin, who bypasses
  // the guard, can perform it (ADR-0010 "platform role").
  perm("licence.install", "settings", "Install or replace the instance licence", {
    sensitive: true,
    assignable: false,
  }),
  perm("audit.read", "audit", "Read the audit log", { sensitive: true }),
  // Sync & device enrolment (T20). Managing device credentials (pairing codes,
  // revoke/wipe) and reviewing the quarantine are sensitive, audited actions;
  // reading terminal health is a plain read. Raising the resync epoch after a
  // server restore is an operator action, kept to Owner/Admin (not on Manager).
  perm("sync.devices.manage", "sync", "Pair, revoke and wipe POS devices", { sensitive: true }),
  perm("sync.quarantine.manage", "sync", "Review and resolve quarantined commands", {
    sensitive: true,
  }),
  perm("sync.health.read", "sync", "View terminal sync health"),
  perm("sync.resync", "sync", "Raise the resync epoch after a server restore", {
    sensitive: true,
  }),
  // The device-authenticated sync endpoints (/sync/v1/*) authenticate with a
  // device credential, not a staff session, so they carry no user permission:
  // this key is nominal (public routes skip the RBAC guard) but must be governed
  // so the route-registry contract holds. Never role-assignable.
  perm("sync.device", "sync", "Device sync endpoint (device-authenticated)", {
    assignable: false,
  }),
  // Import / export and data migration (T16). Both are audited: a bulk import
  // changes master data wholesale, and an export removes data from the instance
  // (security.md "data export" is a sensitive, audited action).
  perm("data.import", "data", "Import data (bulk upload)", { sensitive: true }),
  perm("data.export", "data", "Export data", { sensitive: true }),
  // Support impersonation (T12). Granting/revoking consent and seeing its state
  // is a tenant-admin action gated by `users.manage`; starting or ending an
  // impersonation session is a Compass platform action — like `licence.install`,
  // it is not assignable, so no tenant role (Owner included) holds it; only a
  // platform admin, who bypasses the guard, can perform it.
  perm("platform.impersonate", "platform", "Start a support impersonation session", {
    sensitive: true,
    assignable: false,
  }),
  // Accepting a staff invitation is done by the invitee before they have any
  // membership (often while unauthenticated): self-service, never role-assigned.
  perm("users.invite.accept", "users", "Accept a staff invitation", {
    selfService: true,
    assignable: false,
  }),
  // Self-service (any authenticated member; not role-assignable)
  perm("identity.self.read", "identity", "Read own identity", {
    selfService: true,
    assignable: false,
  }),
  perm("identity.self.write", "identity", "Manage own sessions", {
    selfService: true,
    assignable: false,
  }),
  perm("access.me.read", "access", "Read own permissions", {
    selfService: true,
    assignable: false,
  }),
  perm("access.override.request", "access", "Request a manager override token", {
    selfService: true,
    assignable: false,
  }),
  // Scaffold (T02 example module; recognised so its routes validate)
  perm("example.item.read", "example", "Example: read items", { assignable: false }),
  perm("example.item.write", "example", "Example: write items", { assignable: false }),
] as const;

const BY_KEY: ReadonlyMap<string, Permission> = new Map(PERMISSIONS.map((p) => [p.key, p]));

/** Every permission key in the catalogue. */
export const PERMISSION_KEYS: readonly string[] = PERMISSIONS.map((p) => p.key);

/** The catalogue entry for a key, or `undefined` if the key is not governed. */
export function getPermission(key: string): Permission | undefined {
  return BY_KEY.get(key);
}

/** Is `key` a governed permission (in the catalogue)? */
export function isKnownPermission(key: string): boolean {
  return BY_KEY.has(key);
}

/** Does `key` pass the guard for any authenticated member (self-service)? */
export function isSelfServicePermission(key: string): boolean {
  return BY_KEY.get(key)?.selfService ?? false;
}

/** Is performing `key` audited? */
export function isSensitivePermission(key: string): boolean {
  return BY_KEY.get(key)?.sensitive ?? false;
}

/** The permission keys that may be granted to roles (Owner receives all of them). */
export function assignablePermissionKeys(): string[] {
  return PERMISSIONS.filter((p) => p.assignable).map((p) => p.key);
}

/** Is `key` a known, assignable permission (may be put on a custom role)? */
export function isAssignablePermissionKey(key: string): boolean {
  return BY_KEY.get(key)?.assignable ?? false;
}
