/**
 * Fetch-based {@link SyncTransport} (T21) — the real HTTP client for the
 * `/sync/v{N}` endpoints (sync-protocol §3, server in T20). Kept thin: it maps
 * each method to one request and turns a non-2xx response into a
 * {@link SyncHttpError} so the client state machine can act on 401/410/426.
 *
 * Not exercised in CI (no server there); covered by the Tauri WebDriver
 * integration tests in the T21b follow-up.
 */

import {
  type Command,
  type DeviceConfig,
  type EnrolRequest,
  type EnrolResponse,
  type HealthReport,
  type PullPage,
  type PushResponse,
  type SnapshotPage,
  SyncHttpError,
  type SyncScope,
  type SyncTransport,
} from "./types.js";

export interface HttpTransportOptions {
  readonly baseUrl: string;
  readonly protocol: number;
  readonly fetch?: typeof fetch;
}

export class HttpSyncTransport implements SyncTransport {
  private accessToken: string | undefined;
  private readonly doFetch: typeof fetch;

  constructor(private readonly opts: HttpTransportOptions) {
    this.doFetch = opts.fetch ?? globalThis.fetch.bind(globalThis);
  }

  setAccessToken(token: string | undefined): void {
    this.accessToken = token;
  }

  private url(path: string): string {
    return `${this.opts.baseUrl.replace(/\/$/, "")}/sync/v${this.opts.protocol}${path}`;
  }

  private async request<T>(path: string, init: RequestInit & { authed?: boolean }): Promise<T> {
    const headers = new Headers(init.headers);
    headers.set("content-type", "application/json");
    if (init.authed && this.accessToken) headers.set("authorization", `Bearer ${this.accessToken}`);
    const res = await this.doFetch(this.url(path), { ...init, headers });
    if (!res.ok) throw new SyncHttpError(res.status, `${init.method ?? "GET"} ${path}`);
    if (res.status === 204) return undefined as T;
    return (await res.json()) as T;
  }

  enrol(req: EnrolRequest): Promise<EnrolResponse> {
    return this.request("/enrol", { method: "POST", body: JSON.stringify(req) });
  }

  refresh(refreshToken: string): Promise<{ accessToken: string; refreshToken: string }> {
    return this.request("/token", { method: "POST", body: JSON.stringify({ refreshToken }) });
  }

  snapshot(scope: SyncScope, page: number): Promise<SnapshotPage> {
    return this.request(`/snapshot?scope=${scope}&page=${page}`, { method: "GET", authed: true });
  }

  pull(scope: SyncScope, cursor: number, limit: number): Promise<PullPage> {
    return this.request(`/pull?scope=${scope}&cursor=${cursor}&limit=${limit}`, {
      method: "GET",
      authed: true,
    });
  }

  push(commands: readonly Command[]): Promise<PushResponse> {
    return this.request("/push", {
      method: "POST",
      authed: true,
      body: JSON.stringify({ protocol: this.opts.protocol, commands }),
    });
  }

  health(report: HealthReport): Promise<void> {
    return this.request("/health", { method: "POST", authed: true, body: JSON.stringify(report) });
  }

  config(): Promise<DeviceConfig> {
    return this.request("/config", { method: "GET", authed: true });
  }
}
