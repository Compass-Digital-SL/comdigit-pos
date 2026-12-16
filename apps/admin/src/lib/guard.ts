import "server-only";
import type { CapabilitiesResponse } from "@comdigit/contracts";
import { notFound, redirect } from "next/navigation";
import { getCapabilities, UnauthenticatedError } from "./api";
import { hasPermission } from "./nav";

/**
 * Server-side page guard for the T12 administration pages. An unauthenticated
 * caller is bounced to sign-in; an authenticated member who lacks the required
 * permission gets a 404 (the page simply does not exist for them — the same
 * deny-by-default stance the API route guard takes). Returns the capabilities so
 * the page can tailor itself (e.g. a platform admin sees everything).
 */
export async function requirePermission(permission: string): Promise<CapabilitiesResponse> {
  let caps: CapabilitiesResponse;
  try {
    caps = await getCapabilities();
  } catch (error) {
    if (error instanceof UnauthenticatedError) redirect("/signin");
    throw error;
  }
  if (!hasPermission(caps, permission)) notFound();
  return caps;
}
