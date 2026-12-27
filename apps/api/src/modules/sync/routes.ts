import {
  ConfigResponse,
  DeviceParams,
  DeviceResponse,
  EnrolBody,
  EnrolResponse,
  EpochResponse,
  FixReplayBody,
  HealthBody,
  HealthResponse,
  ListQuarantineQuery,
  ListQuarantineResponse,
  PairingResponse,
  PullQuery,
  PullResponse,
  PushBody,
  PushResponse,
  QuarantineParams,
  QuarantineResponse,
  RaiseEpochBody,
  SnapshotQuery,
  SnapshotResponse,
  TerminalHealthResponse,
  TokenBody,
  TokenResponse,
  VoidQuarantineBody,
} from "@comdigit/contracts";
import { z } from "zod";
import { ForbiddenError } from "../../errors.js";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";
import { RevokedError } from "./errors.js";
import * as svc from "./service.js";

/**
 * The `sync` module's routes (T20). Two families:
 *
 *  - **Device endpoints** `/sync/v1/*` — enrol, token, snapshot, pull, push,
 *    health, config. These are `public` (no staff session): a terminal
 *    authenticates with its **device credential** (pairing code / refresh token /
 *    Bearer access token), verified inside the handler. They are pinned in
 *    `require-session.integration.test.ts`'s reviewed public list.
 *  - **Back-office endpoints** `/sync/*` — pairing, device revoke, quarantine
 *    review, terminal-health view, resync epoch. Ordinary staff-authed routes
 *    gated by the `sync.*` permissions.
 *
 * `sync` is always-on spine, so there is no licence gate.
 */

// Device-authed (public) route scaffolds.
const DEVICE = { module: "sync", permission: "sync.device", public: true } as const;
// Back-office (staff-authed) route scaffolds.
const DEVICES_MANAGE = {
  module: "sync",
  permission: "sync.devices.manage",
  rateClass: "write",
} as const;
const QUAR_MANAGE = {
  module: "sync",
  permission: "sync.quarantine.manage",
  rateClass: "write",
} as const;
const HEALTH_READ = { module: "sync", permission: "sync.health.read", rateClass: "read" } as const;
const RESYNC = { module: "sync", permission: "sync.resync", rateClass: "write" } as const;

const DevicesResponse = z.object({ devices: z.array(DeviceResponse) });

const routes: AnyRouteDef[] = [
  // --- Device endpoints (/sync/v1/*) ---------------------------------------
  defineRoute({
    method: "POST",
    url: "/sync/v1/enrol",
    ...DEVICE,
    rateClass: "auth",
    summary: "Enrol a device with a pairing code and its public key (§2.2).",
    schema: { body: EnrolBody, response: EnrolResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return svc.enrol(ctx, i.body);
    },
  }),
  defineRoute({
    method: "POST",
    url: "/sync/v1/token",
    ...DEVICE,
    rateClass: "auth",
    summary: "Rotate the device access + refresh tokens (§2.2).",
    schema: { body: TokenBody, response: TokenResponse },
    handler: async (ctx, i) => svc.rotateToken(ctx, i.body.refreshToken),
  }),
  defineRoute({
    method: "GET",
    url: "/sync/v1/snapshot",
    ...DEVICE,
    rateClass: "sync",
    summary: "Initial full load for a scope (§4), paged.",
    schema: { query: SnapshotQuery, response: SnapshotResponse },
    handler: async (ctx, i) => {
      const device = await svc.authenticateDevice(ctx);
      if (device.status === "revoked") throw new RevokedError();
      const q: { scope: typeof i.query.scope; pageToken?: string; limit?: number } = {
        scope: i.query.scope,
      };
      if (i.query.pageToken !== undefined) q.pageToken = i.query.pageToken;
      if (i.query.limit !== undefined) q.limit = i.query.limit;
      return svc.snapshot(ctx, device, q);
    },
  }),
  defineRoute({
    method: "GET",
    url: "/sync/v1/pull",
    ...DEVICE,
    rateClass: "sync",
    summary: "Deltas since a per-scope cursor, with tombstones (§4).",
    schema: { query: PullQuery, response: PullResponse },
    handler: async (ctx, i) => {
      const device = await svc.authenticateDevice(ctx);
      if (device.status === "revoked") throw new RevokedError();
      const q: { scope: typeof i.query.scope; cursor?: number; limit?: number } = {
        scope: i.query.scope,
      };
      if (i.query.cursor !== undefined) q.cursor = i.query.cursor;
      if (i.query.limit !== undefined) q.limit = i.query.limit;
      return svc.pull(ctx, device, q);
    },
  }),
  defineRoute({
    method: "POST",
    url: "/sync/v1/push",
    ...DEVICE,
    rateClass: "sync",
    summary: "Push a batch of commands in terminal_seq order (§5).",
    schema: { body: PushBody, response: PushResponse },
    handler: async (ctx, i) => {
      const device = await svc.authenticateDevice(ctx);
      // The token's terminal is the only one it may push for: a credential can
      // never act as another terminal (covers the `terminalId` body field).
      if (i.body.terminalId !== device.terminalId) {
        throw new ForbiddenError("The access token is for a different terminal.");
      }
      // A revoked device may push its pending commands exactly once, then wipes;
      // after that acknowledgement every call is 410 (sync-protocol §2.4).
      if (device.status === "revoked" && device.wipeAcked) throw new RevokedError();
      const result = await svc.processPush(ctx, i.body);
      if (device.status === "revoked") await svc.ackWipe(ctx, device.terminalId);
      return result;
    },
  }),
  defineRoute({
    method: "POST",
    url: "/sync/v1/health",
    ...DEVICE,
    rateClass: "sync",
    summary: "Report terminal health; the response carries the wipe flag (§3).",
    schema: { body: HealthBody, response: HealthResponse },
    handler: async (ctx, i) => {
      const device = await svc.authenticateDevice(ctx);
      if (i.body.terminalId !== device.terminalId) {
        throw new ForbiddenError("The access token is for a different terminal.");
      }
      return svc.ingestHealth(ctx, device, i.body);
    },
  }),
  defineRoute({
    method: "GET",
    url: "/sync/v1/config",
    ...DEVICE,
    rateClass: "sync",
    summary: "Device profile, settings, keymap and feature registry (§3).",
    schema: { response: ConfigResponse },
    handler: async (ctx) => {
      const device = await svc.authenticateDevice(ctx);
      if (device.status === "revoked") throw new RevokedError();
      return svc.getConfig(ctx, device);
    },
  }),

  // --- Back-office: device administration -----------------------------------
  defineRoute({
    method: "POST",
    url: "/sync/devices/:terminalId/pairing-code",
    ...DEVICES_MANAGE,
    summary: "Mint a pairing code for a terminal (§2.1).",
    schema: { params: DeviceParams, response: PairingResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return svc.createPairing(ctx, i.params.terminalId);
    },
  }),
  defineRoute({
    method: "GET",
    url: "/sync/devices",
    ...HEALTH_READ,
    summary: "List enrolled devices and their status.",
    schema: { response: DevicesResponse },
    handler: async (ctx) => ({ devices: await svc.listDevices(ctx) }),
  }),
  defineRoute({
    method: "GET",
    url: "/sync/devices/:terminalId",
    ...HEALTH_READ,
    summary: "One device's enrolment status.",
    schema: { params: DeviceParams, response: DeviceResponse },
    handler: async (ctx, i) => svc.getDevice(ctx, i.params.terminalId),
  }),
  defineRoute({
    method: "POST",
    url: "/sync/devices/:terminalId/revoke",
    ...DEVICES_MANAGE,
    summary: "Revoke a device; it wipes after its next contact (§2.4).",
    schema: { params: DeviceParams, response: DeviceResponse },
    handler: async (ctx, i) => svc.revokeDevice(ctx, i.params.terminalId),
  }),

  // --- Back-office: quarantine ----------------------------------------------
  defineRoute({
    method: "GET",
    url: "/sync/quarantine",
    ...QUAR_MANAGE,
    rateClass: "read",
    summary: "List quarantined commands (C13).",
    schema: { query: ListQuarantineQuery, response: ListQuarantineResponse },
    handler: async (ctx, i) => ({ items: await svc.listQuarantine(ctx, i.query.status) }),
  }),
  defineRoute({
    method: "POST",
    url: "/sync/quarantine/:id/replay",
    ...QUAR_MANAGE,
    summary: "Fix-and-replay a quarantined command (applies once; audited).",
    schema: { params: QuarantineParams, body: FixReplayBody, response: QuarantineResponse },
    handler: async (ctx, i) => ({
      item: await svc.replayQuarantine(ctx, i.params.id, i.body.payload),
    }),
  }),
  defineRoute({
    method: "POST",
    url: "/sync/quarantine/:id/void",
    ...QUAR_MANAGE,
    summary: "Void a quarantined command with a reason (audited).",
    schema: { params: QuarantineParams, body: VoidQuarantineBody, response: QuarantineResponse },
    handler: async (ctx, i) => ({
      item: await svc.voidQuarantine(ctx, i.params.id, i.body.reason),
    }),
  }),

  // --- Back-office: terminal health & resync epoch --------------------------
  defineRoute({
    method: "GET",
    url: "/sync/terminals/health",
    ...HEALTH_READ,
    summary: "Latest health per terminal (unsynced count/age, version, clock, self-check).",
    schema: { response: TerminalHealthResponse },
    handler: async (ctx) => ({ items: await svc.terminalHealthView(ctx) }),
  }),
  defineRoute({
    method: "GET",
    url: "/sync/resync-epoch",
    ...HEALTH_READ,
    summary: "The current resync epoch (§7).",
    schema: { response: EpochResponse },
    handler: async (ctx) => svc.getEpoch(ctx),
  }),
  defineRoute({
    method: "POST",
    url: "/sync/resync-epoch",
    ...RESYNC,
    summary: "Raise the resync epoch after a server restore (§7; audited).",
    schema: { body: RaiseEpochBody, response: EpochResponse },
    handler: async (ctx, i) => svc.raiseEpoch(ctx, i.body.reason),
  }),
];

export const syncRoutes: readonly AnyRouteDef[] = routes;
