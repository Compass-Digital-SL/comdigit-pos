import "server-only";
import type { CapabilitiesResponse, ListLocationsResponse } from "@comdigit/contracts";
import { cookies } from "next/headers";
import { LOCATION_COOKIE, LOCATION_HEADER } from "./constants";

/**
 * Server-side access to the COMDIGIT POS API. The admin is a BFF: the browser
 * only ever talks to this origin (see `app/bff/[...path]/route.ts`), so session
 * cookies stay first-party (`SameSite=Lax`, docs/architecture/security.md) and
 * the CSP `connect-src` is `'self'`. Server Components call the API directly
 * here, forwarding the caller's cookie.
 */

/** The backend origin, reachable only from the server (never shipped to the browser). */
export function apiInternalUrl(): string {
  return (process.env.API_INTERNAL_URL ?? "http://localhost:3001").replace(/\/$/, "");
}

export class UnauthenticatedError extends Error {
  constructor() {
    super("Not authenticated");
    this.name = "UnauthenticatedError";
  }
}

/** Forward the request cookie and the active location (if chosen) to the API. */
async function authForward(): Promise<Record<string, string>> {
  const cookieStore = await cookies();
  const cookie = cookieStore.toString();
  const result: Record<string, string> = { accept: "application/json" };
  if (cookie) result.cookie = cookie;
  const locationId = cookieStore.get(LOCATION_COOKIE)?.value;
  if (locationId) result[LOCATION_HEADER] = locationId;
  return result;
}

/** GET a JSON endpoint as the current member. Throws {@link UnauthenticatedError} on 401. */
export async function apiGet<T>(path: string): Promise<T> {
  const response = await fetch(`${apiInternalUrl()}${path}`, {
    headers: await authForward(),
    cache: "no-store",
  });
  if (response.status === 401 || response.status === 403) throw new UnauthenticatedError();
  if (!response.ok) throw new Error(`API ${path} failed: ${response.status}`);
  return (await response.json()) as T;
}

/** The signed-in member's capabilities (modules, permissions, limits, settings). */
export function getCapabilities(): Promise<CapabilitiesResponse> {
  return apiGet<CapabilitiesResponse>("/me/capabilities");
}

/** The tenant's locations for the location switcher (empty on insufficient permission). */
export async function getLocations(): Promise<ListLocationsResponse["locations"]> {
  try {
    const { locations } = await apiGet<ListLocationsResponse>("/tenancy/locations");
    return locations;
  } catch (error) {
    if (error instanceof UnauthenticatedError) return [];
    throw error;
  }
}
