import {
  AdjustStockBody,
  AdjustStockResponse,
  AllocateFefoQuery,
  AllocateFefoResponse,
  ApproveCountBody,
  BatchResponse,
  CloseTransferBody,
  ConflictResponse,
  CostResponse,
  CreateBatchBody,
  CreateSerialBody,
  CreateStockCountBody,
  CreateTransferBody,
  LevelQuery,
  LevelResponse,
  ListBatchesQuery,
  ListBatchesResponse,
  ListConflictsQuery,
  ListConflictsResponse,
  ListLevelsQuery,
  ListLevelsResponse,
  ListMovementsQuery,
  ListMovementsResponse,
  ListSerialsQuery,
  ListSerialsResponse,
  ListStockCountsQuery,
  ListStockCountsResponse,
  ListTransfersQuery,
  ListTransfersResponse,
  LowStockQuery,
  LowStockResponse,
  NegativeStockResponse,
  RecallTraceResponse,
  ReceiveTransferBody,
  RecordMovementsBody,
  RecordMovementsResponse,
  ReorderPointResponse,
  ResolveConflictBody,
  ResourceParams,
  SellSerialBody,
  SerialHistoryQuery,
  SerialHistoryResponse,
  SerialResponse,
  SetReorderPointBody,
  SetSerialStatusBody,
  StockCountResponse,
  SubmitCountBody,
  TransferResponse,
  VerifyLevelsResponse,
  WarrantyLookupQuery,
  WarrantyLookupResponse,
} from "@comdigit/contracts";
import { permittedLocations } from "../../location-scope.js";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";
import * as svc from "./service.js";
// Transfers and stock-takes (T19) depend on the service's ledger primitives, so
// they are imported directly here (not re-exported through ./service) to keep the
// module's dependency graph acyclic.
import * as counts from "./stock-counts.js";
import * as transfers from "./transfers.js";

/**
 * The `inventory` module's routes (T17). Inventory is always-on spine, so there
 * is no module guard; reads require `inventory.read`, writes `inventory.manage`
 * (T09 enforces). Serial/warranty routes additionally gate on the
 * `serials-warranty` module inside the service. Every route declares its module,
 * permission, rate class and request/response schemas.
 */

const READ = { module: "inventory", permission: "inventory.read", rateClass: "read" } as const;
const WRITE = { module: "inventory", permission: "inventory.manage", rateClass: "write" } as const;
/** Stock-take variance approval is a sensitive action with its own permission (T19). */
const APPROVE = {
  module: "inventory",
  permission: "inventory.approve_variance",
  rateClass: "write",
} as const;

const routes: AnyRouteDef[] = [
  // --- Movements -----------------------------------------------------------
  defineRoute({
    method: "POST",
    url: "/inventory/movements",
    ...WRITE,
    summary:
      "Record a batch of stock movements (append-only ledger; levels + cost in the same tx).",
    schema: { body: RecordMovementsBody, response: RecordMovementsResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { results: await svc.recordMovements(ctx, i.body.movements) };
    },
  }),

  defineRoute({
    method: "GET",
    url: "/inventory/movements",
    ...READ,
    summary: "The movement history (append-only ledger), optionally by variant and/or location.",
    schema: { query: ListMovementsQuery, response: ListMovementsResponse },
    handler: async (ctx, i) =>
      svc.listMovements(ctx, {
        variantId: i.query.variantId,
        locationId: i.query.locationId,
        limit: i.query.limit ?? 50,
        offset: i.query.offset ?? 0,
      }),
  }),

  // --- Levels --------------------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/inventory/levels",
    ...READ,
    summary: "List stock levels (optionally filtered by location and/or variant).",
    schema: { query: ListLevelsQuery, response: ListLevelsResponse },
    handler: async (ctx, i) =>
      svc.listLevels(ctx, {
        locationId: i.query.locationId,
        variantId: i.query.variantId,
        limit: i.query.limit ?? 100,
        offset: i.query.offset ?? 0,
      }),
  }),
  defineRoute({
    method: "GET",
    url: "/inventory/levels/one",
    ...READ,
    summary: "Get one variant's stock level at one location (≤ 20 ms p95 at 100k variants).",
    schema: { query: LevelQuery, response: LevelResponse },
    handler: async (ctx, i) => ({
      level: await svc.getLevel(ctx, i.query.variantId, i.query.locationId),
    }),
  }),
  defineRoute({
    method: "GET",
    url: "/inventory/levels/negative",
    ...READ,
    summary: "The negative-stock report (oversold positions, sync C1).",
    schema: { response: NegativeStockResponse },
    handler: async (ctx) => ({ items: await svc.negativeStock(ctx) }),
  }),
  defineRoute({
    method: "GET",
    url: "/inventory/levels/verify",
    ...READ,
    summary: "Recompute levels from the ledger and report drift (nightly job surface).",
    schema: { response: VerifyLevelsResponse },
    handler: async (ctx) => svc.verifyStockLevels(ctx.tx, permittedLocations(ctx)),
  }),

  // --- Adjustments ---------------------------------------------------------
  defineRoute({
    method: "POST",
    url: "/inventory/adjust",
    ...WRITE,
    summary: "Adjust a level by a signed delta with a reason (audited).",
    schema: { body: AdjustStockBody, response: AdjustStockResponse },
    handler: async (ctx, i) => svc.adjustStock(ctx, i.body),
  }),

  // --- Cost ----------------------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/inventory/cost",
    ...READ,
    summary: "Weighted-average cost for a variant at a location.",
    schema: { query: LevelQuery, response: CostResponse },
    handler: async (ctx, i) => ({
      cost: await svc.getCost(ctx, i.query.variantId, i.query.locationId),
    }),
  }),

  // --- Reorder points & low stock ------------------------------------------
  defineRoute({
    method: "PUT",
    url: "/inventory/reorder-points",
    ...WRITE,
    summary: "Set the reorder point and quantity for a variant at a location.",
    schema: { body: SetReorderPointBody, response: ReorderPointResponse },
    handler: async (ctx, i) => ({ reorderPoint: await svc.setReorderPoint(ctx, i.body) }),
  }),
  defineRoute({
    method: "GET",
    url: "/inventory/low-stock",
    ...READ,
    summary: "Variants at or below their reorder point (optionally for one location).",
    schema: { query: LowStockQuery, response: LowStockResponse },
    handler: async (ctx, i) => ({ items: await svc.lowStock(ctx, i.query.locationId) }),
  }),

  // --- Batches & expiry (T18) ----------------------------------------------
  defineRoute({
    method: "POST",
    url: "/inventory/batches",
    ...WRITE,
    summary: "Register a batch/lot (requires batches-expiry; audited).",
    schema: { body: CreateBatchBody, response: BatchResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { batch: await svc.createBatch(ctx, i.body) };
    },
  }),
  defineRoute({
    method: "GET",
    url: "/inventory/batches",
    ...READ,
    summary: "List batches (by variant; near-expiry / active-as-of filters; FEFO order).",
    schema: { query: ListBatchesQuery, response: ListBatchesResponse },
    handler: async (ctx, i) =>
      svc.listBatches(ctx, {
        variantId: i.query.variantId,
        expiringBefore: i.query.expiringBefore,
        activeAsOf: i.query.activeAsOf,
        limit: i.query.limit ?? 100,
        offset: i.query.offset ?? 0,
      }),
  }),
  defineRoute({
    method: "GET",
    url: "/inventory/batches/allocate",
    ...READ,
    summary: "FEFO allocation plan for issuing a quantity (earliest expiry first; C6).",
    schema: { query: AllocateFefoQuery, response: AllocateFefoResponse },
    handler: async (ctx, i) =>
      svc.allocateFefoForVariant(ctx, i.query.variantId, i.query.locationId, i.query.qtyMilli),
  }),
  defineRoute({
    method: "GET",
    url: "/inventory/batches/:id",
    ...READ,
    summary: "Get a batch by id.",
    schema: { params: ResourceParams, response: BatchResponse },
    handler: async (ctx, i) => ({ batch: await svc.getBatch(ctx, i.params.id) }),
  }),
  defineRoute({
    method: "GET",
    url: "/inventory/batches/:id/recall",
    ...READ,
    summary: "Recall trace: remaining stock by location and every sale of a batch (PH-8).",
    schema: { params: ResourceParams, response: RecallTraceResponse },
    handler: async (ctx, i) => svc.recallTrace(ctx, i.params.id),
  }),

  // --- Serials -------------------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/inventory/serials",
    ...READ,
    summary: "List serials/IMEIs (optionally by variant and/or status).",
    schema: { query: ListSerialsQuery, response: ListSerialsResponse },
    handler: async (ctx, i) =>
      svc.listSerials(ctx, {
        variantId: i.query.variantId,
        status: i.query.status,
        limit: i.query.limit ?? 100,
        offset: i.query.offset ?? 0,
      }),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/serials",
    ...WRITE,
    summary: "Register a serial/IMEI (IMEI validated by Luhn; requires serials-warranty).",
    schema: { body: CreateSerialBody, response: SerialResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { serial: await svc.createSerial(ctx, i.body) };
    },
  }),
  defineRoute({
    method: "GET",
    url: "/inventory/serials/:id",
    ...READ,
    summary: "Get a serial by id.",
    schema: { params: ResourceParams, response: SerialResponse },
    handler: async (ctx, i) => ({ serial: await svc.getSerialById(ctx, i.params.id) }),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/serials/:id/sell",
    ...WRITE,
    summary: "Mark a serial sold (cannot be sold twice online — 409 on the second attempt).",
    schema: { params: ResourceParams, body: SellSerialBody, response: SerialResponse },
    handler: async (ctx, i) => ({ serial: await svc.sellSerial(ctx, i.params.id, i.body) }),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/serials/:id/status",
    ...WRITE,
    summary: "Set a serial's lifecycle status (returned/rma/written_off/…).",
    schema: { params: ResourceParams, body: SetSerialStatusBody, response: SerialResponse },
    handler: async (ctx, i) => ({ serial: await svc.setSerialStatus(ctx, i.params.id, i.body) }),
  }),

  // --- History & warranty --------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/inventory/serial-history",
    ...READ,
    summary: "A serial's movement history.",
    schema: { query: SerialHistoryQuery, response: SerialHistoryResponse },
    handler: async (ctx, i) => svc.serialHistory(ctx, i.query.serial),
  }),
  defineRoute({
    method: "GET",
    url: "/inventory/warranty",
    ...READ,
    summary: "Warranty lookup by serial: the sale, customer and warranty end date.",
    schema: { query: WarrantyLookupQuery, response: WarrantyLookupResponse },
    handler: async (ctx, i) => svc.warrantyLookup(ctx, i.query.serial),
  }),

  // --- Serial conflicts (sync C5) ------------------------------------------
  defineRoute({
    method: "GET",
    url: "/inventory/serial-conflicts",
    ...READ,
    summary: "List serial double-sale conflicts (open by default).",
    schema: { query: ListConflictsQuery, response: ListConflictsResponse },
    handler: async (ctx, i) => ({ conflicts: await svc.listSerialConflicts(ctx, i.query.status) }),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/serial-conflicts/:id/resolve",
    ...WRITE,
    summary: "Resolve a serial conflict (audited).",
    schema: { params: ResourceParams, body: ResolveConflictBody, response: ConflictResponse },
    handler: async (ctx, i) => ({
      conflict: await svc.resolveSerialConflict(ctx, i.params.id, i.body.resolution),
    }),
  }),

  // --- Transfers (T19) -----------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/inventory/transfers",
    ...READ,
    summary: "List transfers (by status and/or a location on either end).",
    schema: { query: ListTransfersQuery, response: ListTransfersResponse },
    handler: async (ctx, i) =>
      transfers.listTransfers(ctx, {
        status: i.query.status,
        locationId: i.query.locationId,
        limit: i.query.limit ?? 100,
        offset: i.query.offset ?? 0,
      }),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/transfers",
    ...WRITE,
    summary: "Create a draft transfer with its lines (requires the transfers module).",
    schema: { body: CreateTransferBody, response: TransferResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return transfers.createTransfer(ctx, i.body);
    },
  }),
  defineRoute({
    method: "GET",
    url: "/inventory/transfers/:id",
    ...READ,
    summary: "Get a transfer and its lines.",
    schema: { params: ResourceParams, response: TransferResponse },
    handler: async (ctx, i) => transfers.getTransfer(ctx, i.params.id),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/transfers/:id/send",
    ...WRITE,
    summary: "Send a draft transfer: out movements at the source + in-transit (expiry blocked).",
    schema: { params: ResourceParams, response: TransferResponse },
    handler: async (ctx, i) => transfers.sendTransfer(ctx, i.params.id),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/transfers/:id/receive",
    ...WRITE,
    summary: "Receive quantities against a sent transfer (partial allowed; in movements).",
    schema: { params: ResourceParams, body: ReceiveTransferBody, response: TransferResponse },
    handler: async (ctx, i) => transfers.receiveTransfer(ctx, i.params.id, i.body),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/transfers/:id/close",
    ...WRITE,
    summary: "Close a transfer; a short receipt records a discrepancy (reason required).",
    schema: { params: ResourceParams, body: CloseTransferBody, response: TransferResponse },
    handler: async (ctx, i) => transfers.closeTransfer(ctx, i.params.id, i.body.discrepancyReason),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/transfers/:id/cancel",
    ...WRITE,
    summary: "Cancel a draft transfer.",
    schema: { params: ResourceParams, response: TransferResponse },
    handler: async (ctx, i) => transfers.cancelTransfer(ctx, i.params.id),
  }),

  // --- Stock-takes (T19) ---------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/inventory/stock-counts",
    ...READ,
    summary: "List stock-takes (by status and/or location).",
    schema: { query: ListStockCountsQuery, response: ListStockCountsResponse },
    handler: async (ctx, i) =>
      counts.listStockCounts(ctx, {
        status: i.query.status,
        locationId: i.query.locationId,
        limit: i.query.limit ?? 100,
        offset: i.query.offset ?? 0,
      }),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/stock-counts",
    ...WRITE,
    summary: "Create a draft stock-take (full or by category/brand; requires stock-take module).",
    schema: { body: CreateStockCountBody, response: StockCountResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return counts.createStockCount(ctx, i.body);
    },
  }),
  defineRoute({
    method: "GET",
    url: "/inventory/stock-counts/:id",
    ...READ,
    summary: "Get a stock-take with its lines and per-line variance (counted − snapshot).",
    schema: { params: ResourceParams, response: StockCountResponse },
    handler: async (ctx, i) => counts.getStockCount(ctx, i.params.id),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/stock-counts/:id/freeze",
    ...WRITE,
    summary: "Freeze a draft stock-take: snapshot the in-scope levels and begin counting.",
    schema: { params: ResourceParams, response: StockCountResponse },
    handler: async (ctx, i) => counts.freezeStockCount(ctx, i.params.id),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/stock-counts/:id/entries",
    ...WRITE,
    summary: "Submit this counter's tallies (merged across counters).",
    schema: { params: ResourceParams, body: SubmitCountBody, response: StockCountResponse },
    handler: async (ctx, i) => counts.submitCountEntries(ctx, i.params.id, i.body),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/stock-counts/:id/review",
    ...WRITE,
    summary: "Move a counting stock-take to review (freeze the tallies for approval).",
    schema: { params: ResourceParams, response: StockCountResponse },
    handler: async (ctx, i) => counts.reviewStockCount(ctx, i.params.id),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/stock-counts/:id/approve",
    ...APPROVE,
    summary: "Approve the variance: post count_variance movements and audit (approval permission).",
    schema: { params: ResourceParams, body: ApproveCountBody, response: StockCountResponse },
    handler: async (ctx, i) => counts.approveStockCount(ctx, i.params.id, i.body),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/stock-counts/:id/cancel",
    ...WRITE,
    summary: "Cancel a stock-take that has not been approved.",
    schema: { params: ResourceParams, response: StockCountResponse },
    handler: async (ctx, i) => counts.cancelStockCount(ctx, i.params.id),
  }),
];

export const inventoryRoutes: AnyRouteDef[] = routes;
