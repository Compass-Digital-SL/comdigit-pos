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

export const ListMovementsQuery = z.object({
  variantId: uuid.optional(),
  locationId: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export const ListMovementsResponse = z.object({
  movements: z.array(Movement),
  total: z.number().int(),
});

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

// --- Batches & expiry (T18) -------------------------------------------------

/** An ISO calendar day, `YYYY-MM-DD`. */
const isoDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "expected YYYY-MM-DD");

export const Batch = z.object({
  id: uuid,
  variantId: uuid,
  lotNo: z.string(),
  expiryDate: isoDate.nullable(),
  manufactureDate: isoDate.nullable(),
  /** Per-batch MRP ceiling override in minor units (null = use the product MRP). */
  mrpOverrideMinor: minorAmount.nullable(),
  supplierRef: z.string().nullable(),
  note: z.string().nullable(),
});
export type Batch = z.infer<typeof Batch>;

export const CreateBatchBody = z.object({
  variantId: uuid,
  lotNo: z.string().min(1).max(128),
  expiryDate: isoDate.optional(),
  manufactureDate: isoDate.optional(),
  mrpOverrideMinor: minorAmount.nonnegative().optional(),
  supplierRef: z.string().max(128).optional(),
  note,
});
export type CreateBatchBody = z.infer<typeof CreateBatchBody>;

export const BatchResponse = z.object({ batch: Batch });
export const ListBatchesQuery = z.object({
  variantId: uuid.optional(),
  /** Only batches expiring on or before this day (near-expiry / expiry calendar). */
  expiringBefore: isoDate.optional(),
  /** Exclude batches already expired as of this day. */
  activeAsOf: isoDate.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export const ListBatchesResponse = z.object({
  batches: z.array(Batch),
  total: z.number().int(),
});

/** On-hand of one batch at one location (derived from the ledger). */
export const BatchLocationStock = z.object({
  batchId: uuid,
  locationId: uuid,
  qtyMilli,
});
export type BatchLocationStock = z.infer<typeof BatchLocationStock>;

// --- Recall trace (PH-8) ----------------------------------------------------

/** One sale drawn from the recalled batch (sale/customer refs fill in with T23/T31). */
export const RecallSale = z.object({
  movementId: uuid,
  locationId: uuid,
  qtyMilli,
  occurredAt: z.string(),
  saleId: uuid.nullable(),
  customerId: uuid.nullable(),
  customerName: z.string().nullable(),
});
export const RecallTraceResponse = z.object({
  batch: Batch,
  remaining: z.array(BatchLocationStock),
  sales: z.array(RecallSale),
});
export type RecallTraceResponse = z.infer<typeof RecallTraceResponse>;

// --- FEFO allocation preview (C6; used by sales/transfers later) -------------

export const AllocateFefoQuery = z.object({
  variantId: uuid,
  locationId: uuid,
  /** Quantity to issue, in milli units (> 0). */
  qtyMilli: z.coerce.number().int().positive(),
});
export const FefoAllocationLine = z.object({
  batchId: uuid,
  expiryDate: isoDate.nullable(),
  qtyMilli,
});
export const AllocateFefoResponse = z.object({
  lines: z.array(FefoAllocationLine),
  allocatedMilli: qtyMilli,
  shortfallMilli: qtyMilli,
  blockExpired: z.boolean(),
});
export type AllocateFefoResponse = z.infer<typeof AllocateFefoResponse>;

// --- Transfers (T19) --------------------------------------------------------

export const TransferStatus = z.enum(["draft", "sent", "received", "closed", "cancelled"]);
export type TransferStatus = z.infer<typeof TransferStatus>;

export const TransferLine = z.object({
  id: uuid,
  transferId: uuid,
  variantId: uuid,
  batchId: uuid.nullable(),
  serialId: uuid.nullable(),
  /** Dispatched quantity in milli units. */
  qtyMilli,
  /** Quantity accepted at the destination so far. */
  receivedQtyMilli: qtyMilli,
  discrepancyReason: z.string().nullable(),
  note: z.string().nullable(),
});
export type TransferLine = z.infer<typeof TransferLine>;

export const Transfer = z.object({
  id: uuid,
  reference: z.string().nullable(),
  fromLocationId: uuid,
  toLocationId: uuid,
  status: TransferStatus,
  note: z.string().nullable(),
  sentAt: z.string().nullable(),
  receivedAt: z.string().nullable(),
  closedAt: z.string().nullable(),
});
export type Transfer = z.infer<typeof Transfer>;

export const TransferResponse = z.object({ transfer: Transfer, lines: z.array(TransferLine) });

export const CreateTransferLine = z.object({
  variantId: uuid,
  batchId: uuid.optional(),
  serialId: uuid.optional(),
  /** Quantity to transfer, in milli units (> 0). */
  qtyMilli: z.number().int().positive(),
  note,
});
export const CreateTransferBody = z.object({
  fromLocationId: uuid,
  toLocationId: uuid,
  reference: z.string().max(64).optional(),
  note,
  lines: z.array(CreateTransferLine).min(1).max(500),
});
export type CreateTransferBody = z.infer<typeof CreateTransferBody>;

/** Receive a transfer: accept a quantity against each named line (partial allowed). */
export const ReceiveTransferLine = z.object({
  lineId: uuid,
  /** Quantity accepted now, in milli units (> 0, ≤ what is still in transit). */
  receivedMilli: z.number().int().positive(),
});
export const ReceiveTransferBody = z.object({
  lines: z.array(ReceiveTransferLine).min(1).max(500),
  /** Required when the receipt leaves any line short of what was sent. */
  discrepancyReason: z.string().max(2000).optional(),
});
export type ReceiveTransferBody = z.infer<typeof ReceiveTransferBody>;

/** Close a transfer; a reason is required when any line was received short of sent. */
export const CloseTransferBody = z.object({ discrepancyReason: z.string().max(2000).optional() });
export type CloseTransferBody = z.infer<typeof CloseTransferBody>;

export const ListTransfersQuery = z.object({
  status: TransferStatus.optional(),
  locationId: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export const ListTransfersResponse = z.object({
  transfers: z.array(Transfer),
  total: z.number().int(),
});

// --- Stock-takes (T19) ------------------------------------------------------

export const StockCountScope = z.enum(["full", "category", "brand"]);
export type StockCountScope = z.infer<typeof StockCountScope>;
export const StockCountStatus = z.enum(["draft", "counting", "review", "approved", "cancelled"]);
export type StockCountStatus = z.infer<typeof StockCountStatus>;

export const StockCount = z.object({
  id: uuid,
  reference: z.string().nullable(),
  locationId: uuid,
  scope: StockCountScope,
  scopeRef: uuid.nullable(),
  status: StockCountStatus,
  note: z.string().nullable(),
  frozenAt: z.string().nullable(),
  approvedAt: z.string().nullable(),
});
export type StockCount = z.infer<typeof StockCount>;

export const StockCountLine = z.object({
  id: uuid,
  countId: uuid,
  variantId: uuid,
  batchId: uuid.nullable(),
  /**
   * Expected quantity frozen at the start of the count. For a line confirmed as zero
   * on approval (`uncountedAsZero`), the level at approval instead.
   */
  snapshotQtyMilli: qtyMilli,
  /** False until someone submits a tally for the line (a tally of 0 counts). */
  counted: z.boolean(),
  /** Merged counted quantity across all counters. */
  countedQtyMilli: qtyMilli,
  /** The caller's own tally, which their next submission replaces; null if none. */
  myQtyMilli: qtyMilli.nullable(),
  /** Counted − snapshot (signed), the delta posted on approval; 0 while not counted. */
  varianceQtyMilli: qtyMilli,
});
export type StockCountLine = z.infer<typeof StockCountLine>;

export const StockCountResponse = z.object({
  count: StockCount,
  lines: z.array(StockCountLine),
});

export const CreateStockCountBody = z
  .object({
    locationId: uuid,
    scope: StockCountScope.default("full"),
    /** Category or brand id when the scope is not `full`. */
    scopeRef: uuid.optional(),
    reference: z.string().max(64).optional(),
    note,
  })
  .refine((b) => (b.scope === "full" ? !b.scopeRef : !!b.scopeRef), {
    message: "scopeRef is required for a category/brand count and forbidden for a full count",
    path: ["scopeRef"],
  });
export type CreateStockCountBody = z.infer<typeof CreateStockCountBody>;

/** A counter submits (merges) tallies for the lines they counted. +1 per scan client-side. */
export const CountEntryInput = z.object({
  variantId: uuid,
  /** Refused: stock-takes count per product, not per batch. */
  batchId: uuid.optional(),
  /**
   * This counter's tally for the line, in milli units (≥ 0; replaces their prior
   * tally). Entries for the same variant in one request are added up.
   */
  qtyMilli: z.number().int().nonnegative(),
});
export const SubmitCountBody = z.object({
  entries: z.array(CountEntryInput).min(1).max(1000),
});
export type SubmitCountBody = z.infer<typeof SubmitCountBody>;

export const ApproveCountBody = z.object({
  note,
  /** Lines nobody counted keep their stock, unless this confirms there is none. */
  uncountedAsZero: z.boolean().optional(),
});
export type ApproveCountBody = z.infer<typeof ApproveCountBody>;

export const ListStockCountsQuery = z.object({
  status: StockCountStatus.optional(),
  locationId: uuid.optional(),
  limit: z.coerce.number().int().min(1).max(500).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});
export const ListStockCountsResponse = z.object({
  counts: z.array(StockCount),
  total: z.number().int(),
});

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
