/**
 * @comdigit/agent — instance agent (pull-based signed updates), v0 (T06).
 *
 * Public library surface. The CLI entry point is `cli.ts` (bin `comdigit-agent`).
 */
export const packageName = "@comdigit/agent";

export * as commands from "./commands.js";
export { type AgentConfig, loadConfig } from "./config.js";
export {
  type Channel,
  ChannelSchema,
  type Image,
  ImageSchema,
  type Manifest,
  ManifestSchema,
  parseManifest,
} from "./manifest.js";
export { bundleUrl, fetchVerifiedManifest } from "./release-store.js";
export {
  assertSlug,
  type CustomerSecrets,
  generateCustomerSecrets,
  renderCustomerEnv,
  roleNames,
  SLUG_RE,
} from "./secrets.js";
export {
  loadPublicKey,
  SignatureError,
  verifyManifestSignature,
  verifyOrThrow,
} from "./signing.js";
export {
  type BackupRef,
  runUpdate,
  type UpdateEffects,
  type UpdateOutcome,
  type UpdateResult,
  type UpdateStep,
} from "./update/state-machine.js";
