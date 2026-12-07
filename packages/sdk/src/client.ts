/**
 * A small typed fetch client for the COMDIGIT POS API. It knows how to build a
 * URL from a path template and params, attach tenant/auth headers, send JSON and
 * surface errors as {@link ApiError}. The per-endpoint typed surface is layered
 * on top as modules add routes (the manifest in `./generated/endpoints.ts`); the
 * React Query bindings live in `./react`.
 */

export type QueryValue = string | number | boolean | null | undefined;

export interface RequestOptions {
  /** Path params substituted into `{name}` placeholders. */
  params?: Record<string, string | number>;
  /** Query-string values; `null`/`undefined` are omitted. */
  query?: Record<string, QueryValue>;
  /** JSON request body. */
  body?: unknown;
  /** Extra per-request headers. */
  headers?: Record<string, string>;
  signal?: AbortSignal;
}

export interface ApiClientOptions {
  baseUrl: string;
  /** Static or lazily-computed headers (e.g. a bearer token, the tenant id). */
  headers?: Record<string, string> | (() => Record<string, string>);
  /** Fetch implementation (defaults to the global `fetch`; injectable for tests). */
  fetch?: typeof globalThis.fetch;
}

/** A non-2xx API response. `body` is the parsed error payload when JSON. */
export class ApiError extends Error {
  readonly status: number;
  readonly body: unknown;
  constructor(status: number, message: string, body: unknown) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.body = body;
  }
}

/** Substitute `{name}` placeholders in a path with encoded param values. */
export function buildPath(template: string, params: Record<string, string | number> = {}): string {
  return template.replace(/\{(\w+)\}/g, (_match, key: string) => {
    const value = params[key];
    if (value === undefined) throw new Error(`Missing path param "${key}" for ${template}`);
    return encodeURIComponent(String(value));
  });
}

/** Serialise a query object, skipping null/undefined. Returns "" or "?a=1&b=2". */
export function buildQuery(query: Record<string, QueryValue> = {}): string {
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) {
    if (value === null || value === undefined) continue;
    search.append(key, String(value));
  }
  const str = search.toString();
  return str ? `?${str}` : "";
}

export interface ApiClient {
  request<T = unknown>(method: string, pathTemplate: string, options?: RequestOptions): Promise<T>;
  get<T = unknown>(pathTemplate: string, options?: Omit<RequestOptions, "body">): Promise<T>;
  post<T = unknown>(pathTemplate: string, options?: RequestOptions): Promise<T>;
  put<T = unknown>(pathTemplate: string, options?: RequestOptions): Promise<T>;
  patch<T = unknown>(pathTemplate: string, options?: RequestOptions): Promise<T>;
  delete<T = unknown>(pathTemplate: string, options?: Omit<RequestOptions, "body">): Promise<T>;
}

export function createApiClient(options: ApiClientOptions): ApiClient {
  const doFetch = options.fetch ?? globalThis.fetch;
  const baseUrl = options.baseUrl.replace(/\/$/, "");
  const resolveHeaders = () =>
    typeof options.headers === "function" ? options.headers() : (options.headers ?? {});

  async function request<T = unknown>(
    method: string,
    pathTemplate: string,
    opts: RequestOptions = {},
  ): Promise<T> {
    const url = `${baseUrl}${buildPath(pathTemplate, opts.params)}${buildQuery(opts.query)}`;
    const hasBody = opts.body !== undefined;
    const headers: Record<string, string> = {
      accept: "application/json",
      ...resolveHeaders(),
      ...opts.headers,
    };
    if (hasBody) headers["content-type"] = "application/json";

    const response = await doFetch(url, {
      method,
      headers,
      ...(hasBody ? { body: JSON.stringify(opts.body) } : {}),
      ...(opts.signal ? { signal: opts.signal } : {}),
    });

    const text = await response.text();
    const payload: unknown = text ? safeJson(text) : undefined;
    if (!response.ok) {
      const message =
        isRecord(payload) && typeof payload.message === "string"
          ? payload.message
          : `Request failed with status ${response.status}`;
      throw new ApiError(response.status, message, payload);
    }
    return payload as T;
  }

  return {
    request,
    get: (path, opts) => request("GET", path, opts),
    post: (path, opts) => request("POST", path, opts),
    put: (path, opts) => request("PUT", path, opts),
    patch: (path, opts) => request("PATCH", path, opts),
    delete: (path, opts) => request("DELETE", path, opts),
  };
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}
