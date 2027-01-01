/**
 * @comdigit/contracts
 * Zod schemas shared by API and clients (DTOs, sync commands).
 *
 * Module DTO groups are added here as tasks build them (identity → T07).
 */
export const packageName = "@comdigit/contracts";

export function describe(): string {
  return packageName;
}

export * from "./access.js";
export * from "./catalog.js";
export * from "./identity.js";
export * from "./impersonation.js";
export * from "./import.js";
export * from "./inventory.js";
export * from "./modules.js";
export * from "./pricing.js";
export * from "./release.js";
export * from "./sales.js";
export * from "./shifts.js";
export * from "./sync.js";
export * from "./tenancy.js";
export * from "./users.js";
