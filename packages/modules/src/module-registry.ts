/**
 * The module registry (T10; ADR-0017, docs/architecture/modules-and-templates.md).
 *
 * Every feature of the platform belongs to a **module** (a bounded context,
 * ADR-0002). A module declares its id, the modules it depends on, the
 * permission keys it introduces, a Zod **settings schema** (whose defaults are
 * the platform-level settings), and its POS features, navigation entries and
 * report ids. Whether a module is *available* to a tenant is decided elsewhere
 * (licensed — ADR-0010 — and enabled); this file is the single source of truth
 * for *what the modules are* and *how they depend on one another*.
 *
 * R1 modules ship here as definitions with **empty feature stubs**: their
 * permissions and settings are real (so the licence, guard and capabilities can
 * reason about them now), but their routes and UI arrive in later tasks. The
 * always-on modules (identity, tenancy, access, settings, catalog, inventory,
 * audit, sync, printing) are not licensable — they are the spine every tenant
 * has — so they are never gated by the licence.
 */

import { type ZodType, z } from "zod";

/** A navigation entry a module contributes to the admin/POS shell (T11/T12). */
export interface ModuleNav {
  path: string;
  /** i18n message key (resolved by the UI; never a hard-coded string). */
  label: string;
  /** Permission required to see/use the entry, if any. */
  permission?: string;
}

/** A module definition. Created via {@link defineModule}, which fills defaults. */
export interface ModuleDefinition {
  /** Stable module id (kebab-case), e.g. `customer-credit`. */
  id: string;
  /** Short human label (English; UI i18n is a UI concern). */
  label: string;
  /** Module ids this module requires to be enabled. */
  dependsOn: readonly string[];
  /**
   * Whether the module is gated by the licence. `false` = always-on spine
   * (identity, tenancy, …) that every tenant has and the guard never blocks.
   */
  licensable: boolean;
  /** Permission keys this module introduces (must exist in the catalogue). */
  permissions: readonly string[];
  /** The module's settings schema; its defaults are the platform-level values. */
  settings: ZodType;
  /** POS feature flags the module exposes (POS feature registry, later tasks). */
  posFeatures: readonly string[];
  /** Admin/POS navigation entries. */
  nav: readonly ModuleNav[];
  /** Report ids the module contributes. */
  reports: readonly string[];
}

export interface DefineModuleInput {
  id: string;
  label: string;
  dependsOn?: readonly string[];
  /** Defaults to `true`. Always-on modules pass `false`. */
  licensable?: boolean;
  permissions?: readonly string[];
  /** Defaults to an empty object schema (`z.object({})`). */
  settings?: ZodType;
  posFeatures?: readonly string[];
  nav?: readonly ModuleNav[];
  reports?: readonly string[];
}

/** Declare a module. A typed identity function that fills the optional fields. */
export function defineModule(input: DefineModuleInput): ModuleDefinition {
  return {
    id: input.id,
    label: input.label,
    dependsOn: input.dependsOn ?? [],
    licensable: input.licensable ?? true,
    permissions: input.permissions ?? [],
    settings: input.settings ?? z.object({}),
    posFeatures: input.posFeatures ?? [],
    nav: input.nav ?? [],
    reports: input.reports ?? [],
  };
}

const money = () => z.coerce.number().int().nonnegative();
const ppm = () => z.coerce.number().int().min(0).max(1_000_000);

// --- Always-on spine (never licensable, never gated) -----------------------

const alwaysOn: ModuleDefinition[] = [
  defineModule({ id: "identity", label: "Identity", licensable: false }),
  defineModule({ id: "tenancy", label: "Organisation", licensable: false }),
  defineModule({ id: "access", label: "Access control", licensable: false }),
  defineModule({ id: "settings", label: "Settings & modules", licensable: false }),
  defineModule({ id: "catalog", label: "Catalogue (basic)", licensable: false }),
  defineModule({ id: "inventory", label: "Inventory (basic)", licensable: false }),
  defineModule({ id: "audit", label: "Audit log", licensable: false }),
  defineModule({ id: "sync", label: "Sync", licensable: false }),
  defineModule({ id: "printing", label: "Printing", licensable: false }),
  // Import/export and data migration tooling (T16). Always-on onboarding spine;
  // its own module so the route guard and audit reason by it. Entity adapters
  // for catalogue ship now; stock/credit/loyalty adapters register in later tasks.
  defineModule({
    id: "data",
    label: "Import & export",
    licensable: false,
    permissions: ["data.import", "data.export"],
    nav: [{ path: "/data", label: "data.nav.importExport", permission: "data.export" }],
  }),
];

// --- R1 licensable catalogue (empty feature stubs) -------------------------

const licensable: ModuleDefinition[] = [
  defineModule({
    id: "pos-core",
    label: "Point of sale",
    permissions: [
      "sales.sell",
      "sales.quote",
      "sales.void",
      "sales.reverse",
      "sales.refund",
      "shift.open",
      "shift.read",
    ],
    settings: z.object({
      /** Allow selling below available stock. */
      oversellAllow: z.boolean().default(false),
      /** Flag oversold lines for review. */
      oversellFlag: z.boolean().default(true),
      /** Cash rounding to the nearest N minor units (0 = no rounding). */
      cashRoundingMinor: z.coerce.number().int().min(0).default(0),
      /** A shift whose cash is out by more than this raises an alert (minor units). */
      cashVarianceAlertMinor: z.coerce.number().int().min(0).default(10_000),
    }),
    posFeatures: ["tender.cash", "tender.card", "tender.qr", "tender.bank", "shift", "receipt"],
  }),
  defineModule({
    id: "mobile-pos",
    label: "Mobile POS",
    dependsOn: ["pos-core"],
    posFeatures: ["terminal.phone", "scan.camera", "print.bluetooth"],
  }),
  defineModule({
    id: "digital-receipts",
    label: "Digital receipts",
    dependsOn: ["pos-core"],
    settings: z.object({
      whatsapp: z.boolean().default(true),
      sms: z.boolean().default(false),
      hostedLink: z.boolean().default(true),
    }),
    posFeatures: ["receipt.whatsapp", "receipt.sms", "receipt.link"],
  }),
  defineModule({
    id: "multi-location",
    label: "Multiple locations",
    settings: z.object({ locationPricing: z.boolean().default(false) }),
  }),
  defineModule({ id: "transfers", label: "Stock transfers", dependsOn: ["multi-location"] }),
  defineModule({ id: "stock-take", label: "Stock takes" }),
  defineModule({ id: "variants", label: "Variants" }),
  defineModule({
    id: "units-conversion",
    label: "Units & conversions",
    settings: z.object({ allowDecimalQty: z.boolean().default(true) }),
  }),
  defineModule({
    id: "price-levels",
    label: "Price levels",
    settings: z.object({
      defaultLevel: z.enum(["retail", "wholesale", "trade"]).default("retail"),
    }),
    permissions: ["price.override"],
  }),
  defineModule({ id: "serials-warranty", label: "Serials & warranty" }),
  defineModule({
    id: "batches-expiry",
    label: "Batches & expiry",
    settings: z.object({
      /** Days before expiry at which a near-expiry alert is raised. */
      nearExpiryDays: z.coerce.number().int().min(1).max(3650).default(90),
      /**
       * Refuse to sell or transfer an expired batch. Pharmacy forces this on
       * regardless (PH-4); for retail it is configurable and defaults to on.
       */
      blockExpiredSale: z.boolean().default(true),
    }),
  }),
  defineModule({ id: "quotations-invoices", label: "Quotations & invoices" }),
  defineModule({
    id: "customers",
    label: "Customers",
    permissions: ["customers.read", "customers.manage"],
  }),
  defineModule({
    id: "customer-credit",
    label: "Customer credit",
    dependsOn: ["customers"],
    permissions: ["credit.manage", "credit.over_limit"],
    settings: z.object({
      defaultLimitMinor: money().default(0),
      allowOfflineCredit: z.boolean().default(true),
    }),
  }),
  defineModule({
    id: "loyalty",
    label: "Loyalty",
    dependsOn: ["customers"],
    permissions: ["loyalty.view", "loyalty.adjust"],
    settings: z.object({
      /** Points earned per minor unit spent, in ppm (e.g. 10000 = 1 point per 100). */
      earnRatePpm: ppm().default(0),
      /** Value of one point in minor units. */
      pointValueMinor: money().default(0),
      expiryMonths: z.coerce.number().int().min(0).default(12),
    }),
  }),
  defineModule({
    id: "purchasing",
    label: "Purchasing",
    permissions: ["purchasing.manage"],
  }),
  defineModule({ id: "grn", label: "Goods received", dependsOn: ["purchasing"] }),
  defineModule({ id: "supplier-returns", label: "Supplier returns", dependsOn: ["grn"] }),
  defineModule({ id: "payables-basic", label: "Payables (basic)", dependsOn: ["purchasing"] }),
  defineModule({
    id: "pharmacy",
    label: "Pharmacy",
    dependsOn: ["batches-expiry", "customers"],
    permissions: ["pharmacy.dispense_rx"],
    settings: z.object({
      enforceMrp: z.boolean().default(true),
      blockExpired: z.boolean().default(true),
      rxRequiredForRxOnly: z.boolean().default(true),
    }),
  }),
  defineModule({
    id: "advanced-reports",
    label: "Advanced reports",
    permissions: ["reports.view"],
  }),
];

/** Every module definition (always-on spine first, then the licensable catalogue). */
export const MODULES: readonly ModuleDefinition[] = [...alwaysOn, ...licensable];

const BY_ID: ReadonlyMap<string, ModuleDefinition> = new Map(MODULES.map((m) => [m.id, m]));

/** Every module id. */
export const MODULE_IDS: readonly string[] = MODULES.map((m) => m.id);

/** The ids of the licensable modules (those the licence may grant and the guard gates). */
export const LICENSABLE_MODULE_IDS: readonly string[] = licensable.map((m) => m.id);

/** The ids of the always-on spine modules (never gated). */
export const ALWAYS_ON_MODULE_IDS: readonly string[] = alwaysOn.map((m) => m.id);

/** The module definition for an id, or `undefined`. */
export function getModule(id: string): ModuleDefinition | undefined {
  return BY_ID.get(id);
}

/** Is `id` a known module? */
export function isKnownModule(id: string): boolean {
  return BY_ID.has(id);
}

/** Is `id` a licensable module (gated by the licence + enablement)? */
export function isLicensableModule(id: string): boolean {
  return BY_ID.get(id)?.licensable ?? false;
}

/**
 * The transitive dependency closure of a set of module ids (the modules
 * themselves plus everything they depend on, directly or indirectly). Throws on
 * an unknown id. Order is not significant (dependencies may be enabled in any
 * order), so the result is returned sorted for determinism.
 */
export function resolveDependencies(ids: readonly string[]): string[] {
  const out = new Set<string>();
  const visit = (id: string, trail: readonly string[]): void => {
    const mod = BY_ID.get(id);
    if (!mod) throw new Error(`unknown module '${id}'`);
    if (out.has(id)) return;
    if (trail.includes(id)) {
      throw new Error(`module dependency cycle: ${[...trail, id].join(" → ")}`);
    }
    for (const dep of mod.dependsOn) visit(dep, [...trail, id]);
    out.add(id);
  };
  for (const id of ids) visit(id, []);
  return [...out].sort();
}

/**
 * The direct dependencies of `id` that are **not** in `enabled`. Used to reject
 * enabling a module whose dependency is off (acceptance: "Enabling a module
 * whose dependency is off fails with a clear error").
 */
export function missingDependencies(id: string, enabled: ReadonlySet<string>): string[] {
  const mod = BY_ID.get(id);
  if (!mod) throw new Error(`unknown module '${id}'`);
  return mod.dependsOn.filter((dep) => !enabled.has(dep));
}

/** The modules that depend (directly) on `id` and are in `enabled` — blockers for disabling it. */
export function dependentsOf(id: string, enabled: ReadonlySet<string>): string[] {
  return MODULES.filter((m) => enabled.has(m.id) && m.dependsOn.includes(id)).map((m) => m.id);
}
