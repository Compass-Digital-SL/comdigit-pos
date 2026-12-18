import { z } from "zod";

/**
 * Inventory DTOs (T17), shared by the API and its clients/SDK: the stock ledger
 * and its derived levels, weighted-average cost, reorder points, the low-stock
 * and negative-stock queries, and the serial/IMEI lifecycle with warranty lookup
 * and the offline conflict queue.
 *
 * Quantities are integer milli units (`qtyMilli`, thousandths) and money is
 * integer minor units — never a float. Dates/times are ISO strings on the wire.
 * The domain arithmetic lives in `@comdigit/core`.
 */

const uuid = z.string().uuid();
const qtyMilli = z.number().int();
const minorAmount = z.number().int();
const currency = z.string().length(3);
const note = z.string().max(2000).nullish();

export const MovementReason = z.enum([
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
export type MovementReason = z.infer<typeof MovementReason>;

export const SerialTypeKind = z.enum(["serial", "imei"]);
export type SerialTypeKind = z.infer<typeof SerialTypeKind>;

export const SerialStatus = z.enum([
  "in_stock",
  "sold",
  "returned",
  "in_transit",
  "rma",
  "written_off",
]);
export type SerialStatus = z.infer<typeof SerialStatus>;

// --- Movements -------------------------------------------------------------

export const Movement = z.object({
  id: uuid,
  variantId: uuid,
  locationId: uuid,
  batchId: uuid.nullable(),
  serialId: uuid.nullable(),
  qtyMilli,
  unitCostMinor: minorAmount.nullable(),
  currency: z.string(),
  reason: MovementReason,
  refType: z.string().nullable(),
  refId: uuid.nullable(),
  note: z.string().nullable(),
  occurredAt: z.string(),
});
export type Movement = z.infer<typeof Movement>;

/** One line of a `recordMovements` batch (used by sales/GRN/transfers later). */
export const MovementInput = z.object({
  variantId: uuid,
  locationId: uuid,
  /** Signed quantity in milli units (a sale is negative). */
  qtyMilli,
  reason: MovementReason,
  /** Receipt cost (receipts) in minor units; snapshot is derived for sales. */
  unitCostMinor: minorAmount.nonnegative().optional(),
  currency: currency.optional(),
  serialId: uuid.optional(),
  batchId: uuid.optional(),
  refType: z.string().max(64).optional(),
  refId: uuid.optional(),
  note,
});
export type MovementInput = z.infer<typeof MovementInput>;

export const RecordMovementsBody = z.object({
  movements: z.array(MovementInput).min(1).max(500),
});
export type RecordMovementsBody = z.infer<typeof RecordMovementsBody>;

export const MovementResult = z.object({
  movementId: uuid,
  variantId: uuid,
  locationId: uuid,
  resultingQtyMilli: qtyMilli,
  negative: z.boolean(),
  flagged: z.boolean(),
});
export const RecordMovementsResponse = z.object({ results: z.array(MovementResult) });

// --- Adjustments -----------------------------------------------------------

export const AdjustStockBody = z.object({
  variantId: uuid,
  locationId: uuid,
  /** Signed delta in milli units applied to the level (reason recorded + audited). */
  qtyMilli,
  reason: z.enum(["adjustment", "count_variance", "opening"]).default("adjustment"),
  note,
});
export type AdjustStockBody = z.infer<typeof AdjustStockBody>;

// --- Levels ----------------------------------------------------------------

export const StockLevel = z.object({
  variantId: uuid,
  locationId: uuid,
  qtyMilli,
});
export type StockLevel = z.infer<typeof StockLevel>;

export const LevelResponse = z.object({ level: StockLevel });
export const ListLevelsResponse = z.object({
  levels: z.array(StockLevel),
  total: z.number().int(),
});
export const NegativeStockResponse = z.object({ items: z.array(StockLevel) });

export const AdjustStockResponse = z.object({ level: StockLevel, movement: Movement });

export const ListLevelsQuery = z.object({
  locationId: uuid.optional(),
  variantId: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export const LevelQuery = z.object({ variantId: uuid, locationId: uuid });

// --- Cost ------------------------------------------------------------------

export const VariantCost = z.object({
  variantId: uuid,
  locationId: uuid,
  avgCostMinor: minorAmount,
  currency: z.string(),
  onHandQtyMilli: qtyMilli,
});
export type VariantCost = z.infer<typeof VariantCost>;
export const CostResponse = z.object({ cost: VariantCost });

// --- Reorder points & low stock --------------------------------------------

export const ReorderPoint = z.object({
  variantId: uuid,
  locationId: uuid,
  reorderPointMilli: qtyMilli,
  reorderQtyMilli: qtyMilli,
});
export type ReorderPoint = z.infer<typeof ReorderPoint>;

export const SetReorderPointBody = z.object({
  variantId: uuid,
  locationId: uuid,
  reorderPointMilli: qtyMilli.nonnegative(),
  reorderQtyMilli: qtyMilli.nonnegative(),
});
export type SetReorderPointBody = z.infer<typeof SetReorderPointBody>;
export const ReorderPointResponse = z.object({ reorderPoint: ReorderPoint });

export const LowStockItem = z.object({
  variantId: uuid,
  locationId: uuid,
  qtyMilli,
  reorderPointMilli: qtyMilli,
  reorderQtyMilli: qtyMilli,
});
export type LowStockItem = z.infer<typeof LowStockItem>;
export const LowStockQuery = z.object({ locationId: uuid.optional() });
export const LowStockResponse = z.object({ items: z.array(LowStockItem) });

// --- Serials ---------------------------------------------------------------

export const Serial = z.object({
  id: uuid,
  variantId: uuid,
  serial: z.string(),
  serialType: SerialTypeKind,
  status: SerialStatus,
  locationId: uuid.nullable(),
  saleId: uuid.nullable(),
  customerId: uuid.nullable(),
  customerName: z.string().nullable(),
  soldAt: z.string().nullable(),
  warrantyStart: z.string().nullable(),
  warrantyEnd: z.string().nullable(),
  note: z.string().nullable(),
});
export type Serial = z.infer<typeof Serial>;

export const CreateSerialBody = z.object({
  variantId: uuid,
  serial: z.string().min(1).max(128),
  serialType: SerialTypeKind.default("serial"),
  locationId: uuid.optional(),
  note,
});
export type CreateSerialBody = z.infer<typeof CreateSerialBody>;

export const SellSerialBody = z.object({
  saleId: uuid.optional(),
  customerId: uuid.optional(),
  customerName: z.string().max(200).optional(),
  warrantyStart: z.string().optional(),
  warrantyEnd: z.string().optional(),
  locationId: uuid.optional(),
});
export type SellSerialBody = z.infer<typeof SellSerialBody>;

export const SetSerialStatusBody = z.object({
  status: SerialStatus,
  locationId: uuid.optional(),
  note,
});

export type SetSerialStatusBody = z.infer<typeof SetSerialStatusBody>;
export const SerialResponse = z.object({ serial: Serial });
export const ListSerialsQuery = z.object({
  variantId: uuid.optional(),
  status: SerialStatus.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export const ListSerialsResponse = z.object({
  serials: z.array(Serial),
  total: z.number().int(),
});

export const SerialHistoryQuery = z.object({ serial: z.string().min(1).max(128) });
export const SerialHistoryResponse = z.object({
  serial: Serial,
  movements: z.array(Movement),
});

export const WarrantyLookupQuery = z.object({ serial: z.string().min(1).max(128) });
export const WarrantyLookupResponse = z.object({
  serial: Serial,
  warrantyEnd: z.string().nullable(),
  inWarranty: z.boolean(),
  saleId: uuid.nullable(),
  customerId: uuid.nullable(),
  customerName: z.string().nullable(),
});

// --- Serial conflicts (sync C5) --------------------------------------------

export const SerialConflict = z.object({
  id: uuid,
  serial: z.string(),
  serialId: uuid.nullable(),
  reason: z.string(),
  status: z.enum(["open", "resolved"]),
  details: z.record(z.string(), z.unknown()),
  resolution: z.string().nullable(),
  resolvedAt: z.string().nullable(),
});
export type SerialConflict = z.infer<typeof SerialConflict>;

export const ResolveConflictBody = z.object({ resolution: z.string().min(1).max(2000) });
export const ConflictResponse = z.object({ conflict: SerialConflict });
export const ListConflictsQuery = z.object({
  status: z.enum(["open", "resolved"]).optional(),
});
export const ListConflictsResponse = z.object({ conflicts: z.array(SerialConflict) });

// --- Level verification (nightly job surface) ------------------------------

export const LevelDrift = z.object({
  variantId: uuid,
  locationId: uuid,
  levelQtyMilli: qtyMilli,
  ledgerQtyMilli: qtyMilli,
});
export const VerifyLevelsResponse = z.object({
  ok: z.boolean(),
  checked: z.number().int(),
  drift: z.array(LevelDrift),
});
