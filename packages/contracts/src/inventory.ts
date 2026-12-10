import { z } from "zod";

/**
 * Inventory DTOs (T17), shared by the API and its clients/SDK: stock levels and
 * movements (the append-only ledger), adjustments with reason codes, reorder
 * points, the oversell policy, and the serial/IMEI lifecycle (registry, history,
 * warranty lookup and the sync conflict queue). Value sets mirror the Postgres
 * enums in migrations/0012_inventory.sql.
 *
 * Quantities are integers in **milli units** (`qtyMilli`, thousandths) and money
 * is integer **minor units** (ADR-0008), both carried as JSON-safe integers,
 * never a float. Cross-module references (sale, customer) are plain uuids until
 * sales (T23) and customers (T31) land.
 */

const qtyMilli = z.number().int();
const minor = z.number().int();

export const StockMovementReason = z.enum([
  "opening",
  "sale",
  "return",
  "adjustment",
  "transfer_out",
  "transfer_in",
  "grn",
  "supplier_return",
  "count_variance",
  "reversal",
]);
export type StockMovementReason = z.infer<typeof StockMovementReason>;

export const OversellPolicy = z.enum(["allow", "warn"]);
export type OversellPolicy = z.infer<typeof OversellPolicy>;

export const SerialType = z.enum(["serial", "imei"]);
export type SerialType = z.infer<typeof SerialType>;

export const SerialStatus = z.enum([
  "in_stock",
  "sold",
  "returned",
  "in_transit",
  "rma",
  "written_off",
]);
export type SerialStatus = z.infer<typeof SerialStatus>;

// --- Stock levels ----------------------------------------------------------

export const StockLevel = z.object({
  variantId: z.string().uuid(),
  locationId: z.string().uuid(),
  qtyMilli,
  avgCostMinor: minor,
  currency: z.string(),
  reorderPointMilli: qtyMilli.nullable(),
  reorderQtyMilli: qtyMilli.nullable(),
  lowStock: z.boolean(),
});
export type StockLevel = z.infer<typeof StockLevel>;

export const ListStockLevelsQuery = z.object({
  locationId: z.string().uuid(),
  variantId: z.string().uuid().optional(),
  lowStock: z.coerce.boolean().optional(),
  negative: z.coerce.boolean().optional(),
  limit: z.coerce.number().int().min(1).max(1000).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export type ListStockLevelsQuery = z.infer<typeof ListStockLevelsQuery>;

export const ListStockLevelsResponse = z.object({ levels: z.array(StockLevel) });

export const StockLevelQuery = z.object({
  variantId: z.string().uuid(),
  locationId: z.string().uuid(),
});
export type StockLevelQuery = z.infer<typeof StockLevelQuery>;

export const StockLevelResponse = z.object({ level: StockLevel.nullable() });

// --- Reorder points --------------------------------------------------------

export const SetReorder = z.object({
  variantId: z.string().uuid(),
  locationId: z.string().uuid(),
  reorderPointMilli: qtyMilli.nullable(),
  reorderQtyMilli: qtyMilli.nullable(),
});
export type SetReorder = z.infer<typeof SetReorder>;

// --- Movements (the ledger) ------------------------------------------------

export const StockMovement = z.object({
  id: z.string().uuid(),
  variantId: z.string().uuid(),
  locationId: z.string().uuid(),
  batchId: z.string().uuid().nullable(),
  serialId: z.string().uuid().nullable(),
  qtyMilli,
  unitCostMinor: minor.nullable(),
  currency: z.string(),
  reason: StockMovementReason,
  refType: z.string().nullable(),
  refId: z.string().uuid().nullable(),
  reversesId: z.string().uuid().nullable(),
  occurredAt: z.string(),
  note: z.string().nullable(),
});
export type StockMovement = z.infer<typeof StockMovement>;

export const ListMovementsQuery = z.object({
  variantId: z.string().uuid().optional(),
  locationId: z.string().uuid().optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export type ListMovementsQuery = z.infer<typeof ListMovementsQuery>;

export const ListMovementsResponse = z.object({ movements: z.array(StockMovement) });

// --- Adjustments -----------------------------------------------------------

export const CreateAdjustment = z.object({
  variantId: z.string().uuid(),
  locationId: z.string().uuid(),
  /** Signed delta in milli units: positive adds, negative removes. */
  qtyMilli: z
    .number()
    .int()
    .refine((v) => v !== 0, "quantity must be non-zero"),
  reason: z.enum(["adjustment", "count_variance", "opening"]).default("adjustment"),
  /** Per-unit cost (minor) for a positive, cost-bearing adjustment (e.g. opening). */
  unitCostMinor: minor.nonnegative().optional(),
  note: z.string().max(500).optional(),
});
export type CreateAdjustment = z.infer<typeof CreateAdjustment>;

export const AdjustmentResponse = z.object({
  movement: StockMovement,
  level: StockLevel,
  /** True when the adjustment drove (or left) the level negative under `allow`. */
  oversold: z.boolean(),
});
export type AdjustmentResponse = z.infer<typeof AdjustmentResponse>;

// --- Oversell / inventory settings -----------------------------------------

export const InventorySettings = z.object({ oversellPolicy: OversellPolicy });
export type InventorySettings = z.infer<typeof InventorySettings>;

export const UpdateInventorySettings = z.object({
  oversellPolicy: OversellPolicy.optional(),
});
export type UpdateInventorySettings = z.infer<typeof UpdateInventorySettings>;

export const InventorySettingsResponse = z.object({ settings: InventorySettings });

// --- Level verification (nightly drift) ------------------------------------

export const LevelDrift = z.object({
  variantId: z.string().uuid(),
  locationId: z.string().uuid(),
  storedQtyMilli: qtyMilli,
  ledgerQtyMilli: qtyMilli,
});
export type LevelDrift = z.infer<typeof LevelDrift>;

export const VerifyLevelsResponse = z.object({
  checked: z.number().int(),
  drift: z.array(LevelDrift),
});
export type VerifyLevelsResponse = z.infer<typeof VerifyLevelsResponse>;

// --- Serials ---------------------------------------------------------------

export const Serial = z.object({
  id: z.string().uuid(),
  variantId: z.string().uuid(),
  serialNo: z.string(),
  serialType: SerialType,
  status: SerialStatus,
  locationId: z.string().uuid().nullable(),
  saleRefId: z.string().uuid().nullable(),
  customerRefId: z.string().uuid().nullable(),
  warrantyStart: z.string().nullable(),
  warrantyEnd: z.string().nullable(),
});
export type Serial = z.infer<typeof Serial>;

export const RegisterSerial = z.object({
  variantId: z.string().uuid(),
  serialNo: z.string().min(1).max(64),
  serialType: SerialType.optional(),
  locationId: z.string().uuid(),
  /** Receipt cost for the stock movement this serial's unit creates (minor). */
  unitCostMinor: minor.nonnegative().optional(),
  note: z.string().max(500).optional(),
});
export type RegisterSerial = z.infer<typeof RegisterSerial>;

export const SerialResponse = z.object({ serial: Serial });
export const ListSerialsResponse = z.object({ serials: z.array(Serial) });

export const ListSerialsQuery = z.object({
  variantId: z.string().uuid().optional(),
  status: SerialStatus.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export type ListSerialsQuery = z.infer<typeof ListSerialsQuery>;

export const SerialParams = z.object({ id: z.string().uuid() });
export type SerialParams = z.infer<typeof SerialParams>;

export const SellSerial = z.object({
  saleRefId: z.string().uuid().optional(),
  customerRefId: z.string().uuid().optional(),
  warrantyStart: z.string().optional(),
  /** Warranty length in months, applied from warrantyStart (or sale time). */
  warrantyMonths: z.number().int().min(0).max(600).optional(),
  /**
   * Simulate an offline sync arriving for a unit already sold: instead of the
   * online rejection, queue a serial conflict (ADR-0007 C5). Demonstrates the
   * offline double-sale path until the sync server (T20) drives it.
   */
  offlineConflict: z.boolean().optional(),
});
export type SellSerial = z.infer<typeof SellSerial>;

export const SellSerialResponse = z.object({
  serial: Serial,
  /** Set when the sale collided with an already-sold unit and a conflict queued. */
  conflictId: z.string().uuid().nullable(),
});
export type SellSerialResponse = z.infer<typeof SellSerialResponse>;

export const SerialEvent = z.object({
  id: z.string().uuid(),
  serialId: z.string().uuid(),
  fromStatus: SerialStatus.nullable(),
  toStatus: SerialStatus,
  locationId: z.string().uuid().nullable(),
  refType: z.string().nullable(),
  refId: z.string().uuid().nullable(),
  occurredAt: z.string(),
  note: z.string().nullable(),
});
export type SerialEvent = z.infer<typeof SerialEvent>;

export const SerialHistoryResponse = z.object({
  serial: Serial,
  events: z.array(SerialEvent),
});
export type SerialHistoryResponse = z.infer<typeof SerialHistoryResponse>;

// --- Warranty lookup -------------------------------------------------------

export const WarrantyLookupParams = z.object({ serialNo: z.string().min(1).max(64) });
export type WarrantyLookupParams = z.infer<typeof WarrantyLookupParams>;

export const WarrantyLookup = z.object({
  serialNo: z.string(),
  variantId: z.string().uuid(),
  status: SerialStatus,
  saleRefId: z.string().uuid().nullable(),
  customerRefId: z.string().uuid().nullable(),
  warrantyStart: z.string().nullable(),
  warrantyEnd: z.string().nullable(),
  /** True when warrantyEnd is set and in the future. */
  underWarranty: z.boolean(),
});
export type WarrantyLookup = z.infer<typeof WarrantyLookup>;

export const WarrantyLookupResponse = z.object({ warranty: WarrantyLookup });

// --- Serial conflict queue (ADR-0007 C5) -----------------------------------

export const SerialConflict = z.object({
  id: z.string().uuid(),
  serialId: z.string().uuid(),
  serialNo: z.string(),
  status: z.enum(["open", "resolved"]),
  resolution: z.enum(["swap_serial", "reverse_one", "dismissed"]).nullable(),
  saleRefA: z.string().uuid().nullable(),
  saleRefB: z.string().uuid().nullable(),
  detectedAt: z.string(),
  resolvedAt: z.string().nullable(),
  note: z.string().nullable(),
});
export type SerialConflict = z.infer<typeof SerialConflict>;

export const ListSerialConflictsResponse = z.object({ conflicts: z.array(SerialConflict) });

export const ResolveSerialConflict = z.object({
  resolution: z.enum(["swap_serial", "reverse_one", "dismissed"]),
  note: z.string().max(500).optional(),
});
export type ResolveSerialConflict = z.infer<typeof ResolveSerialConflict>;

export const SerialConflictResponse = z.object({ conflict: SerialConflict });
