import { z } from "zod";

/**
 * Tenancy DTOs (T08), shared by the API and its clients/SDK. These cover the
 * location and terminal create/read routes in the API route registry; tenant
 * and membership administration arrive with the back office (T12) and access
 * (T09). The value sets mirror the Postgres enums in migrations/0005_tenancy.sql.
 */

export const TerminalKind = z.enum(["desktop", "phone", "pwa"]);
export type TerminalKind = z.infer<typeof TerminalKind>;

export const TerminalStatus = z.enum(["pending", "active", "revoked"]);
export type TerminalStatus = z.infer<typeof TerminalStatus>;

/** Path params for a single tenancy resource. */
export const TenancyResourceParams = z.object({ id: z.string().uuid() });
export type TenancyResourceParams = z.infer<typeof TenancyResourceParams>;

// --- Locations -------------------------------------------------------------

export const Location = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  address: z.string().nullable(),
  phone: z.string().nullable(),
  receiptPrefix: z.string(),
});
export type Location = z.infer<typeof Location>;

export const CreateLocation = z.object({
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(200),
  address: z.string().max(500).optional(),
  phone: z.string().max(40).optional(),
  /** Unique per tenant; forms the first segment of a receipt number. */
  receiptPrefix: z.string().min(1).max(16),
});
export type CreateLocation = z.infer<typeof CreateLocation>;

export const LocationResponse = z.object({ location: Location });
export type LocationResponse = z.infer<typeof LocationResponse>;

export const CreateLocationResponse = z.object({
  location: Location,
  /** Confirms the outbox event enqueued in the same transaction. */
  event: z.object({ topic: z.string() }),
});
export type CreateLocationResponse = z.infer<typeof CreateLocationResponse>;

export const ListLocationsResponse = z.object({ locations: z.array(Location) });
export type ListLocationsResponse = z.infer<typeof ListLocationsResponse>;

// --- Terminals -------------------------------------------------------------

export const Terminal = z.object({
  id: z.string().uuid(),
  locationId: z.string().uuid(),
  kind: TerminalKind,
  code: z.string(),
  name: z.string(),
  status: TerminalStatus,
});
export type Terminal = z.infer<typeof Terminal>;

export const CreateTerminal = z.object({
  /** The location this terminal belongs to; must be a location of the tenant. */
  locationId: z.string().uuid(),
  kind: TerminalKind,
  code: z.string().min(1).max(32),
  name: z.string().min(1).max(200),
});
export type CreateTerminal = z.infer<typeof CreateTerminal>;

export const TerminalResponse = z.object({ terminal: Terminal });
export type TerminalResponse = z.infer<typeof TerminalResponse>;

export const CreateTerminalResponse = z.object({
  terminal: Terminal,
  /** Confirms the outbox event enqueued in the same transaction. */
  event: z.object({ topic: z.string() }),
});
export type CreateTerminalResponse = z.infer<typeof CreateTerminalResponse>;

export const ListTerminalsResponse = z.object({ terminals: z.array(Terminal) });
export type ListTerminalsResponse = z.infer<typeof ListTerminalsResponse>;
