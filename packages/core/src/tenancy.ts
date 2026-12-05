/**
 * Tenant tax-identity rules (T08). Pure domain logic shared by the API and its
 * clients (CLAUDE.md: a rule that must agree offline and online lives in core).
 * The data-model keeps a tenant's TIN and VAT flag; this is the rule that ties
 * them together, used wherever a tenant is created or edited (provisioning now,
 * the back office in T12).
 */

/** A Sri Lankan TIN (taxpayer identification number) is exactly 9 digits. */
export function isValidTin(tin: string): boolean {
  return /^[0-9]{9}$/.test(tin);
}

export interface TenantTaxIdentity {
  vatRegistered: boolean;
  tin?: string | null;
}

export type TinValidation = { ok: true } | { ok: false; reason: "missing" | "format" };

/**
 * A VAT-registered tenant must carry a TIN, and any TIN that is present must be
 * 9 digits. A tenant that is not VAT-registered may omit the TIN, but if it
 * provides one the format still applies.
 */
export function validateTenantTin(input: TenantTaxIdentity): TinValidation {
  const tin = input.tin?.trim() ?? "";
  if (input.vatRegistered && tin === "") return { ok: false, reason: "missing" };
  if (tin !== "" && !isValidTin(tin)) return { ok: false, reason: "format" };
  return { ok: true };
}
