import { ApiError } from "../../errors.js";

/**
 * Sync-specific error responses (T20, sync-protocol §2.4 and §3). The generic
 * problem-document machinery (errors.ts) maps any {@link ApiError} to RFC 9457,
 * so these just pick the right status and a stable machine `code`.
 */

/**
 * The device credential was revoked (sync-protocol §2.4). Returned on every
 * device call except a single final push and the health report: the device must
 * delete its local database and journal. `410 revoked`.
 */
export class RevokedError extends ApiError {
  constructor(detail = "This device has been revoked and must wipe its local data.") {
    super({ status: 410, code: "device-revoked", title: "Gone", detail });
  }
}

/**
 * The client speaks a protocol the server no longer serves (N-2 or older, or one
 * it does not recognise — sync-protocol §3). The device keeps selling offline
 * and updates. `426 Upgrade Required`.
 */
export class UpgradeRequiredError extends ApiError {
  constructor(detail = "This client protocol version is no longer supported. Please update.") {
    super({ status: 426, code: "upgrade-required", title: "Upgrade Required", detail });
  }
}

/**
 * Thrown by a command handler to send the command to quarantine instead of
 * applying it (sync-protocol §5/C13). It is never surfaced as an HTTP error: the
 * push processor catches it, parks the command with the reason, and reports
 * `quarantined` for that command while the rest of the batch proceeds.
 */
export class QuarantineError extends Error {
  constructor(public readonly reason: string) {
    super(reason);
    this.name = "QuarantineError";
  }
}
