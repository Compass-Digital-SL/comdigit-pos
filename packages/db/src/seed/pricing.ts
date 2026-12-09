import type { Sql } from "../client.js";

/**
 * Pricing/VAT baseline seed (T14). Depends on {@link seedCatalogBaseline} having
 * inserted the standard tax classes (STD/EXEMPT/ZERO). Adds:
 *  - a `pricing_settings` row for the tenant (tax-inclusive, cash rounding to the
 *    nearest rupee, LKR, not VAT-registered — the shop confirms at go-live);
 *  - the preset VAT rates: STD 18% (180000 ppm), EXEMPT and ZERO at 0.
 *
 * Idempotent: the settings row is one-per-tenant (ON CONFLICT on tenant_id), and
 * a rate is inserted only when the class has none yet. Rates and the registration
 * flag are configuration a professional verifies before go-live (ADR-0018).
 */

/** The preset rate per tax-class code, in ppm. */
const PRESET_RATES: { code: string; ppm: number }[] = [
  { code: "STD", ppm: 180_000 },
  { code: "EXEMPT", ppm: 0 },
  { code: "ZERO", ppm: 0 },
];

/** Cash rounding to the nearest rupee (100 minor units) by default for LKR. */
const DEFAULT_CASH_ROUNDING_STEP = 100;

export async function seedPricingBaseline(tx: Sql, tenantId: string): Promise<void> {
  await tx`
    INSERT INTO pricing_settings (tenant_id, pricing_mode, cash_rounding_step, base_currency)
    VALUES (${tenantId}, 'inclusive', ${DEFAULT_CASH_ROUNDING_STEP}, 'LKR')
    ON CONFLICT (tenant_id) DO NOTHING
  `;
  for (const r of PRESET_RATES) {
    await tx`
      INSERT INTO tax_rates (tenant_id, tax_class_id, ppm, effective_from)
      SELECT ${tenantId}, tc.id, ${r.ppm}, now()
      FROM tax_classes tc
      WHERE tc.tenant_id = ${tenantId} AND tc.code = ${r.code}
        AND NOT EXISTS (
          SELECT 1 FROM tax_rates tr
          WHERE tr.tenant_id = ${tenantId} AND tr.tax_class_id = tc.id
        )
    `;
  }
}
