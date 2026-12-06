/**
 * @comdigit/sdk — generated typed API client.
 *
 * The endpoint manifest in `./generated/endpoints.ts` is generated from the
 * API's OpenAPI document (`pnpm --filter @comdigit/sdk generate`), which is
 * itself emitted from the Zod route schemas. The manifest grows automatically
 * as modules add routes; the full request/response-typed client is layered on
 * top in later tasks.
 */
export const packageName = "@comdigit/sdk";

export {
  type ApiClient,
  type ApiClientOptions,
  ApiError,
  buildPath,
  buildQuery,
  createApiClient,
  type QueryValue,
  type RequestOptions,
} from "./client.js";
export {
  type ApiEndpoint,
  type EndpointOperationId,
  endpoints,
  type HttpMethod,
} from "./generated/endpoints.js";
