import type { Sql } from "../client.js";

/**
 * Catalogue seeding (T13): the baseline reference data every tenant needs (tax
 * classes, common units) and the sample category set each R1 template presets
 * (modules-and-templates.md). The full template YAML and provisioning tests are
 * T38; this provides the category sets those build on and that the catalog
 * integration tests exercise. The `tx`-taking helpers run inside a caller's
 * transaction that already set `app.tenant_id`.
 */

/** The standard tax classes (rates with effective dates are configured in T14). */
const TAX_CLASSES: { code: string; name: string }[] = [
  { code: "STD", name: "Standard VAT" },
  { code: "EXEMPT", name: "Exempt" },
  { code: "ZERO", name: "Zero-rated" },
];

/** Common units. allowsDecimal marks a measure sold by decimal quantity. */
const UNITS: { code: string; name: string; allowsDecimal: boolean }[] = [
  { code: "pcs", name: "Piece", allowsDecimal: false },
  { code: "box", name: "Box", allowsDecimal: false },
  { code: "pack", name: "Pack", allowsDecimal: false },
  { code: "kg", name: "Kilogram", allowsDecimal: true },
  { code: "g", name: "Gram", allowsDecimal: true },
  { code: "m", name: "Metre", allowsDecimal: true },
  { code: "cm", name: "Centimetre", allowsDecimal: true },
  { code: "l", name: "Litre", allowsDecimal: true },
];

export interface CategorySeed {
  code: string;
  name: string;
  /** Marks a medicine category (pharmacy attributes required when pharmacy is on). */
  isMedicine?: boolean;
}

/**
 * The sample top-level category set each R1 template presets. Keyed by the
 * template id used in modules-and-templates.md / packages/modules/templates.
 */
export const TEMPLATE_CATEGORY_SETS: Record<string, CategorySeed[]> = {
  "general-retail": [
    { code: "GEN", name: "General" },
    { code: "FOOD", name: "Food & Beverage" },
    { code: "HOUSE", name: "Household" },
  ],
  "fancy-gift": [
    { code: "GIFT", name: "Gifts" },
    { code: "TOYS", name: "Toys" },
    { code: "STAT", name: "Stationery" },
  ],
  "mobile-phones": [
    { code: "PHONE", name: "Phones" },
    { code: "ACC", name: "Accessories" },
    { code: "PART", name: "Spare Parts" },
  ],
  computers: [
    { code: "LAPTOP", name: "Laptops" },
    { code: "DESKTOP", name: "Desktops" },
    { code: "PERIPH", name: "Peripherals" },
  ],
  hardware: [
    { code: "TOOLS", name: "Tools" },
    { code: "BUILD", name: "Building Materials" },
    { code: "PAINT", name: "Paint" },
  ],
  electrical: [
    { code: "CABLE", name: "Cable" },
    { code: "LIGHT", name: "Lighting" },
    { code: "SWITCH", name: "Switches & Sockets" },
  ],
  electronics: [
    { code: "AUDIO", name: "Audio" },
    { code: "TV", name: "Television" },
    { code: "APPL", name: "Appliances" },
  ],
  cosmetics: [
    { code: "MAKEUP", name: "Make-up" },
    { code: "SKIN", name: "Skincare" },
    { code: "FRAG", name: "Fragrance" },
  ],
  pharmacy: [
    { code: "RX", name: "Prescription Medicines", isMedicine: true },
    { code: "OTC", name: "Over-the-counter", isMedicine: true },
    { code: "SURG", name: "Surgical & Consumables" },
    { code: "PERS", name: "Personal Care" },
  ],
};

/** Insert the standard tax classes and common units for a tenant (idempotent by code). */
export async function seedCatalogBaseline(tx: Sql, tenantId: string): Promise<void> {
  for (const tc of TAX_CLASSES) {
    await tx`
      INSERT INTO tax_classes (tenant_id, code, name)
      VALUES (${tenantId}, ${tc.code}, ${tc.name})
      ON CONFLICT (tenant_id, code) DO NOTHING
    `;
  }
  for (const u of UNITS) {
    await tx`
      INSERT INTO units (tenant_id, code, name, allows_decimal)
      VALUES (${tenantId}, ${u.code}, ${u.name}, ${u.allowsDecimal})
      ON CONFLICT (tenant_id, code) DO NOTHING
    `;
  }
}

/**
 * Insert a template's sample category set for a tenant (idempotent by code).
 * Unknown template keys insert nothing. Returns the number of categories seeded.
 */
export async function seedTemplateCategories(
  tx: Sql,
  tenantId: string,
  templateKey: string,
): Promise<number> {
  const categories = TEMPLATE_CATEGORY_SETS[templateKey] ?? [];
  let n = 0;
  for (let i = 0; i < categories.length; i++) {
    const cat = categories[i] as CategorySeed;
    await tx`
      INSERT INTO categories (tenant_id, code, name, is_medicine, sort_order)
      VALUES (${tenantId}, ${cat.code}, ${cat.name}, ${cat.isMedicine ?? false}, ${i})
      ON CONFLICT (tenant_id, code) DO NOTHING
    `;
    n++;
  }
  return n;
}

/** Standalone: open a tenant-scoped tx and seed the baseline + a template's categories. */
export async function seedTemplateCatalog(
  sql: Sql,
  tenantId: string,
  templateKey: string,
): Promise<void> {
  await sql.begin(async (tx) => {
    await tx`SELECT set_config('app.tenant_id', ${tenantId}, true)`;
    const scoped = tx as unknown as Sql;
    await seedCatalogBaseline(scoped, tenantId);
    await seedTemplateCategories(scoped, tenantId, templateKey);
  });
}
