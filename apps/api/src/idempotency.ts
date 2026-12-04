import { createHash } from "node:crypto";
import type { TenantTx } from "./db.js";
import { ConflictError } from "./errors.js";

/**
 * Idempotency-Key handling for POSTs. The lookup, the pending marker, the
 * handler's side effects and the stored response all live in the **same**
 * request transaction, so a committed first attempt can be replayed exactly and
 * a rolled-back attempt leaves no trace (the next retry re-executes cleanly).
 */

export function hashRequest(method: string, url: string, body: unknown): string {
  return createHash("sha256").update(JSON.stringify({ method, url, body })).digest("hex");
}

export interface RunResult<T> {
  statusCode: number;
  body: T;
}

export interface IdempotencyOutcome<T> extends RunResult<T> {
  /** True when the response was replayed from the store (handler not re-run). */
  replayed: boolean;
}

function isUniqueViolation(err: unknown): boolean {
  return typeof err === "object" && err !== null && (err as { code?: string }).code === "23505";
}

/**
 * Execute `run` under an Idempotency-Key. On a first call the result is stored
 * and returned; on a replay with the same key the stored response is returned
 * **without re-executing `run`**; a key reused with a different request body is
 * rejected (409), and a key whose first attempt is still in flight is a 409.
 */
export async function withIdempotency<T>(
  tx: TenantTx,
  key: string,
  method: string,
  url: string,
  body: unknown,
  run: () => Promise<RunResult<T>>,
): Promise<IdempotencyOutcome<T>> {
  const requestHash = hashRequest(method, url, body);

  const existing = (await tx`
    select status, request_hash, response_status, response_body
    from idempotency_keys
    where idempotency_key = ${key}
  `) as unknown as {
    status: string;
    request_hash: string;
    response_status: number | null;
    response_body: unknown;
  }[];

  const prior = existing[0];
  if (prior) {
    if (prior.request_hash !== requestHash) {
      throw new ConflictError(
        "Idempotency-Key was reused with a different request.",
        "idempotency-key-reuse",
      );
    }
    if (prior.status === "completed") {
      return {
        replayed: true,
        statusCode: prior.response_status ?? 200,
        body: prior.response_body as T,
      };
    }
    throw new ConflictError(
      "A request with this Idempotency-Key is already in progress.",
      "idempotency-in-progress",
    );
  }

  try {
    await tx`
      insert into idempotency_keys (tenant_id, idempotency_key, request_hash, status, method, url)
      values (
        nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${key}, ${requestHash}, 'pending', ${method}, ${url}
      )
    `;
  } catch (err) {
    if (isUniqueViolation(err)) {
      throw new ConflictError(
        "A request with this Idempotency-Key is already in progress.",
        "idempotency-in-progress",
      );
    }
    throw err;
  }

  const result = await run();

  await tx`
    update idempotency_keys
    set status = 'completed', response_status = ${result.statusCode},
        response_body = ${tx.json(result.body as never)}
    where idempotency_key = ${key}
  `;

  return { replayed: false, statusCode: result.statusCode, body: result.body };
}
