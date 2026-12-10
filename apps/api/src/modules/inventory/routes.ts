import {
  AdjustmentResponse,
  CreateAdjustment,
  InventorySettingsResponse,
  ListMovementsQuery,
  ListMovementsResponse,
  ListSerialConflictsResponse,
  ListSerialsQuery,
  ListSerialsResponse,
  ListStockLevelsQuery,
  ListStockLevelsResponse,
  RegisterSerial,
  ResolveSerialConflict,
  SellSerial,
  SellSerialResponse,
  SerialConflictResponse,
  SerialHistoryResponse,
  SerialParams,
  SerialResponse,
  SetReorder,
  StockLevelQuery,
  StockLevelResponse,
  UpdateInventorySettings,
  VerifyLevelsResponse,
  WarrantyLookupParams,
  WarrantyLookupResponse,
} from "@comdigit/contracts";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";
import * as svc from "./service.js";

/**
 * The `inventory` module routes (T17): stock levels and the ledger, adjustments,
 * reorder points, the oversell policy, level verification, and the serial/IMEI
 * lifecycle with warranty lookup and the sync conflict queue. Inventory is an
 * always-on spine module, so there is no module guard here; reads require
 * `inventory.read`, writes `inventory.manage` (T09 enforces). The serial routes
 * are additionally gated inside the service by the `serials-warranty` module.
 */

const READ = { module: "inventory", permission: "inventory.read", rateClass: "read" } as const;
const WRITE = { module: "inventory", permission: "inventory.manage", rateClass: "write" } as const;

const routes: AnyRouteDef[] = [
  // --- Levels --------------------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/inventory/levels",
    ...READ,
    summary: "List stock levels for a location (optionally low-stock or negative only).",
    schema: { query: ListStockLevelsQuery, response: ListStockLevelsResponse },
    handler: async (ctx, i) => ({ levels: await svc.listLevels(ctx, i.query) }),
  }),
  defineRoute({
    method: "GET",
    url: "/inventory/level",
    ...READ,
    summary: "Get the stock level for one variant at one location.",
    schema: { query: StockLevelQuery, response: StockLevelResponse },
    handler: async (ctx, i) => ({
      level: await svc.getLevel(ctx, i.query.variantId, i.query.locationId),
    }),
  }),
  defineRoute({
    method: "PUT",
    url: "/inventory/reorder",
    ...WRITE,
    summary: "Set the reorder point and quantity for a variant at a location.",
    schema: { body: SetReorder, response: StockLevelResponse },
    handler: async (ctx, i) => ({ level: await svc.setReorder(ctx, i.body) }),
  }),

  // --- Movements (ledger) --------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/inventory/movements",
    ...READ,
    summary: "List stock movements (the append-only ledger).",
    schema: { query: ListMovementsQuery, response: ListMovementsResponse },
    handler: async (ctx, i) => ({ movements: await svc.listMovements(ctx, i.query) }),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/adjustments",
    ...WRITE,
    summary: "Record a stock adjustment (reason + audit; oversell policy enforced).",
    schema: { body: CreateAdjustment, response: AdjustmentResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return svc.createAdjustment(ctx, i.body);
    },
  }),

  // --- Oversell / settings -------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/inventory/settings",
    ...READ,
    summary: "Get the tenant inventory settings (oversell policy).",
    schema: { response: InventorySettingsResponse },
    handler: async (ctx) => ({ settings: await svc.getInventorySettings(ctx) }),
  }),
  defineRoute({
    method: "PATCH",
    url: "/inventory/settings",
    ...WRITE,
    summary: "Update the tenant inventory settings (oversell policy).",
    schema: { body: UpdateInventorySettings, response: InventorySettingsResponse },
    handler: async (ctx, i) => ({ settings: await svc.updateInventorySettings(ctx, i.body) }),
  }),

  // --- Level verification (nightly drift; also callable on demand) ---------
  defineRoute({
    method: "GET",
    url: "/inventory/levels/verify",
    ...READ,
    summary: "Recompute levels from the ledger and report any drift.",
    schema: { response: VerifyLevelsResponse },
    handler: async (ctx) => svc.verifyStockLevels(ctx.tx),
  }),

  // --- Serials / IMEI ------------------------------------------------------
  defineRoute({
    method: "POST",
    url: "/inventory/serials",
    ...WRITE,
    summary: "Register a serial/IMEI unit into stock.",
    schema: { body: RegisterSerial, response: SerialResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { serial: await svc.registerSerial(ctx, i.body) };
    },
  }),
  defineRoute({
    method: "GET",
    url: "/inventory/serials",
    ...READ,
    summary: "List serials (optionally by variant or status).",
    schema: { query: ListSerialsQuery, response: ListSerialsResponse },
    handler: async (ctx, i) => ({ serials: await svc.listSerials(ctx, i.query) }),
  }),
  defineRoute({
    method: "GET",
    url: "/inventory/serials/:id/history",
    ...READ,
    summary: "Get a serial's status history.",
    schema: { params: SerialParams, response: SerialHistoryResponse },
    handler: async (ctx, i) => svc.serialHistory(ctx, i.params.id),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/serials/:id/sell",
    ...WRITE,
    summary: "Mark a serial sold (online double-sale rejected; offline queues a conflict).",
    schema: { params: SerialParams, body: SellSerial, response: SellSerialResponse },
    handler: async (ctx, i) => svc.sellSerial(ctx, i.params.id, i.body),
  }),
  defineRoute({
    method: "GET",
    url: "/inventory/warranty/:serialNo",
    ...READ,
    summary: "Warranty lookup by serial: sale, customer and warranty end date.",
    schema: { params: WarrantyLookupParams, response: WarrantyLookupResponse },
    handler: async (ctx, i) => ({ warranty: await svc.warrantyLookup(ctx, i.params.serialNo) }),
  }),

  // --- Serial conflict queue (ADR-0007 C5) ---------------------------------
  defineRoute({
    method: "GET",
    url: "/inventory/serial-conflicts",
    ...READ,
    summary: "List open serial conflicts.",
    schema: { response: ListSerialConflictsResponse },
    handler: async (ctx) => ({ conflicts: await svc.listSerialConflicts(ctx) }),
  }),
  defineRoute({
    method: "POST",
    url: "/inventory/serial-conflicts/:id/resolve",
    ...WRITE,
    summary: "Resolve a serial conflict (swap serial / reverse one / dismiss).",
    schema: { params: SerialParams, body: ResolveSerialConflict, response: SerialConflictResponse },
    handler: async (ctx, i) => ({
      conflict: await svc.resolveSerialConflict(ctx, i.params.id, i.body),
    }),
  }),
];

export const inventoryRoutes: AnyRouteDef[] = routes;
