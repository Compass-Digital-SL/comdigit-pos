/** Public surface of the POS sync client (T21). */
export { Backoff, type BackoffConfig, DEFAULT_BACKOFF } from "./backoff.js";
export {
  SyncClient,
  type SyncClientDeps,
  type SyncPhase,
  type SyncStatus,
} from "./client.js";
export { HttpSyncTransport, type HttpTransportOptions } from "./http-transport.js";
export {
  MAX_BATCH_BYTES,
  MAX_BATCH_COMMANDS,
  Outbox,
  type OutboxSnapshot,
} from "./outbox.js";
export {
  type Command,
  type Cursors,
  type DeviceConfig,
  type DeviceCredential,
  type EnrolRequest,
  type EnrolResponse,
  type HealthReport,
  type PullPage,
  type PushResponse,
  type PushResult,
  type PushStatus,
  type SnapshotPage,
  SYNC_SCOPES,
  SyncHttpError,
  type SyncScope,
  type SyncTransport,
  TerminalRevokedError,
  UpgradeRequiredError,
} from "./types.js";
