import type {
  Barcode,
  Brand,
  Category,
  CreateBarcode,
  CreateBrand,
  CreateCategory,
  CreateCustomFieldDef,
  CreateProduct,
  CreateTaxClass,
  CreateUnit,
  CreateUnitConversion,
  CreateVariant,
  CustomFieldDef,
  PharmacyAttributes,
  Product,
  TaxClass,
  Unit,
  UnitConversion,
  UpdateBrand,
  UpdateCategory,
  UpdateCustomFieldDef,
  UpdateProduct,
  UpdateTaxClass,
  UpdateUnit,
  UpdateVariant,
  Variant,
} from "@comdigit/contracts";
import {
  generateInternalBarcode,
  parseBarcode,
  sniffImage,
  validateUnitConversions,
} from "@comdigit/core";
import { ApiError, BadRequestError, ConflictError, NotFoundError } from "../../errors.js";
import { enqueueOutbox } from "../../outbox.js";
import type { RouteContext } from "../../registry/define-route.js";
import { isModuleEnabled } from "../settings/index.js";
import type { ImageStore } from "./storage.js";

/**
 * The `catalog` module service (T13) — the only public surface for the catalogue
 * (ADR-0002). Every function takes the request's TenantTx/RouteContext, so all
 * queries run under RLS. The catalogue is always-on, but its advanced fields are
 * gated: variant creation needs `variants`; decimal selling needs
 * `units-conversion`; serial/warranty needs `serials-warranty`; batch tracking
 * needs `batches-expiry`; pharmacy attributes need `pharmacy`. A field set while
 * its module is off is rejected (422), so the stored data always matches the
 * licensed feature set.
 */

export const PRODUCT_CREATED = "catalog.product.created";
export const PRODUCT_UPDATED = "catalog.product.updated";
export const PRODUCT_ARCHIVED = "catalog.product.archived";

/** 5 MiB cap on an uploaded image (decoded bytes). */
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024;
/** Reject absurdly large dimensions (decompression-bomb guard). */
export const MAX_IMAGE_DIMENSION = 10_000;

// --- Error helpers ---------------------------------------------------------

/** A field was set while its module is disabled — reject rather than drop it. */
class FeatureDisabledError extends ApiError {
  constructor(field: string, moduleId: string) {
    super({
      status: 422,
      code: "module-feature-disabled",
      title: "Unprocessable Entity",
      detail: `'${field}' requires the '${moduleId}' module, which is not enabled.`,
    });
  }
}

/** Map a Postgres unique/FK violation to a friendly 409/400. */
function asDbError(err: unknown): never {
  const e = err as { code?: string; constraint_name?: string };
  if (e?.code === "23505") {
    const c = e.constraint_name ?? "";
    if (c.includes("sku")) throw new ConflictError("That SKU is already in use.", "sku-taken");
    if (c.includes("barcodes_tenant_code"))
      throw new ConflictError("That barcode is already in use.", "barcode-taken");
    if (c.includes("code")) throw new ConflictError("That code is already in use.", "code-taken");
    throw new ConflictError("A record with these unique values already exists.");
  }
  if (e?.code === "23503") {
    throw new BadRequestError("A referenced record does not exist for this tenant.");
  }
  throw err;
}

const num = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));
const iso = (v: unknown): string | null => (v ? new Date(v as string).toISOString() : null);

// --- Gating ----------------------------------------------------------------

async function enabled(ctx: RouteContext, moduleId: string): Promise<boolean> {
  return isModuleEnabled(ctx.tx, ctx.tenantId, moduleId);
}

// =====================================================================
// Categories
// =====================================================================

type CategoryRow = {
  id: string;
  parent_id: string | null;
  code: string;
  name: string;
  is_medicine: boolean;
  sort_order: number;
  archived_at: string | null;
};
const toCategory = (r: CategoryRow): Category => ({
  id: r.id,
  parentId: r.parent_id,
  code: r.code,
  name: r.name,
  isMedicine: r.is_medicine,
  sortOrder: r.sort_order,
  archivedAt: iso(r.archived_at),
});

export async function listCategories(ctx: RouteContext): Promise<Category[]> {
  const rows = (await ctx.tx`
    select id, parent_id, code, name, is_medicine, sort_order, archived_at
    from categories order by sort_order asc, code asc limit 1000
  `) as unknown as CategoryRow[];
  return rows.map(toCategory);
}

export async function getCategory(ctx: RouteContext, id: string): Promise<Category> {
  const rows = (await ctx.tx`
    select id, parent_id, code, name, is_medicine, sort_order, archived_at
    from categories where id = ${id}
  `) as unknown as CategoryRow[];
  if (!rows[0]) throw new NotFoundError(`category ${id} not found`);
  return toCategory(rows[0]);
}

export async function createCategory(ctx: RouteContext, body: CreateCategory): Promise<Category> {
  try {
    const rows = (await ctx.tx`
      insert into categories (tenant_id, parent_id, code, name, is_medicine, sort_order)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${body.parentId ?? null}, ${body.code}, ${body.name},
        ${body.isMedicine ?? false}, ${body.sortOrder ?? 0})
      returning id, parent_id, code, name, is_medicine, sort_order, archived_at
    `) as unknown as CategoryRow[];
    return toCategory(rows[0] as CategoryRow);
  } catch (err) {
    asDbError(err);
  }
}

export async function updateCategory(
  ctx: RouteContext,
  id: string,
  body: UpdateCategory,
): Promise<Category> {
  await getCategory(ctx, id);
  try {
    const rows = (await ctx.tx`
      update categories set
        parent_id = ${body.parentId === undefined ? ctx.tx`parent_id` : (body.parentId ?? null)},
        code = ${body.code ?? ctx.tx`code`},
        name = ${body.name ?? ctx.tx`name`},
        is_medicine = ${body.isMedicine ?? ctx.tx`is_medicine`},
        sort_order = ${body.sortOrder ?? ctx.tx`sort_order`}
      where id = ${id}
      returning id, parent_id, code, name, is_medicine, sort_order, archived_at
    `) as unknown as CategoryRow[];
    return toCategory(rows[0] as CategoryRow);
  } catch (err) {
    asDbError(err);
  }
}

export async function archiveCategory(ctx: RouteContext, id: string): Promise<Category> {
  await getCategory(ctx, id);
  const rows = (await ctx.tx`
    update categories set archived_at = now() where id = ${id}
    returning id, parent_id, code, name, is_medicine, sort_order, archived_at
  `) as unknown as CategoryRow[];
  return toCategory(rows[0] as CategoryRow);
}

// =====================================================================
// Brands
// =====================================================================

type NamedRow = { id: string; code: string; name: string; archived_at: string | null };
const toNamed = (r: NamedRow) => ({
  id: r.id,
  code: r.code,
  name: r.name,
  archivedAt: iso(r.archived_at),
});

export async function listBrands(ctx: RouteContext): Promise<Brand[]> {
  const rows = (await ctx.tx`
    select id, code, name, archived_at from brands order by name asc limit 1000
  `) as unknown as NamedRow[];
  return rows.map(toNamed);
}
export async function createBrand(ctx: RouteContext, body: CreateBrand): Promise<Brand> {
  try {
    const rows = (await ctx.tx`
      insert into brands (tenant_id, code, name)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${body.code}, ${body.name})
      returning id, code, name, archived_at
    `) as unknown as NamedRow[];
    return toNamed(rows[0] as NamedRow);
  } catch (err) {
    asDbError(err);
  }
}
export async function updateBrand(
  ctx: RouteContext,
  id: string,
  body: UpdateBrand,
): Promise<Brand> {
  try {
    const rows = (await ctx.tx`
      update brands set code = ${body.code ?? ctx.tx`code`}, name = ${body.name ?? ctx.tx`name`}
      where id = ${id} returning id, code, name, archived_at
    `) as unknown as NamedRow[];
    if (!rows[0]) throw new NotFoundError(`brand ${id} not found`);
    return toNamed(rows[0]);
  } catch (err) {
    asDbError(err);
  }
}
export async function archiveBrand(ctx: RouteContext, id: string): Promise<Brand> {
  const rows = (await ctx.tx`
    update brands set archived_at = now() where id = ${id} returning id, code, name, archived_at
  `) as unknown as NamedRow[];
  if (!rows[0]) throw new NotFoundError(`brand ${id} not found`);
  return toNamed(rows[0]);
}

// =====================================================================
// Tax classes
// =====================================================================

export async function listTaxClasses(ctx: RouteContext): Promise<TaxClass[]> {
  const rows = (await ctx.tx`
    select id, code, name, archived_at from tax_classes order by code asc limit 1000
  `) as unknown as NamedRow[];
  return rows.map(toNamed);
}
export async function createTaxClass(ctx: RouteContext, body: CreateTaxClass): Promise<TaxClass> {
  try {
    const rows = (await ctx.tx`
      insert into tax_classes (tenant_id, code, name)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${body.code}, ${body.name})
      returning id, code, name, archived_at
    `) as unknown as NamedRow[];
    return toNamed(rows[0] as NamedRow);
  } catch (err) {
    asDbError(err);
  }
}
export async function updateTaxClass(
  ctx: RouteContext,
  id: string,
  body: UpdateTaxClass,
): Promise<TaxClass> {
  try {
    const rows = (await ctx.tx`
      update tax_classes set code = ${body.code ?? ctx.tx`code`}, name = ${body.name ?? ctx.tx`name`}
      where id = ${id} returning id, code, name, archived_at
    `) as unknown as NamedRow[];
    if (!rows[0]) throw new NotFoundError(`tax class ${id} not found`);
    return toNamed(rows[0]);
  } catch (err) {
    asDbError(err);
  }
}
export async function archiveTaxClass(ctx: RouteContext, id: string): Promise<TaxClass> {
  const rows = (await ctx.tx`
    update tax_classes set archived_at = now() where id = ${id}
    returning id, code, name, archived_at
  `) as unknown as NamedRow[];
  if (!rows[0]) throw new NotFoundError(`tax class ${id} not found`);
  return toNamed(rows[0]);
}

// =====================================================================
// Units + conversions
// =====================================================================

type UnitRow = {
  id: string;
  code: string;
  name: string;
  allows_decimal: boolean;
  archived_at: string | null;
};
const toUnit = (r: UnitRow): Unit => ({
  id: r.id,
  code: r.code,
  name: r.name,
  allowsDecimal: r.allows_decimal,
  archivedAt: iso(r.archived_at),
});

export async function listUnits(ctx: RouteContext): Promise<Unit[]> {
  const rows = (await ctx.tx`
    select id, code, name, allows_decimal, archived_at from units order by code asc limit 1000
  `) as unknown as UnitRow[];
  return rows.map(toUnit);
}
export async function createUnit(ctx: RouteContext, body: CreateUnit): Promise<Unit> {
  try {
    const rows = (await ctx.tx`
      insert into units (tenant_id, code, name, allows_decimal)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${body.code}, ${body.name}, ${body.allowsDecimal ?? false})
      returning id, code, name, allows_decimal, archived_at
    `) as unknown as UnitRow[];
    return toUnit(rows[0] as UnitRow);
  } catch (err) {
    asDbError(err);
  }
}
export async function updateUnit(ctx: RouteContext, id: string, body: UpdateUnit): Promise<Unit> {
  try {
    const rows = (await ctx.tx`
      update units set code = ${body.code ?? ctx.tx`code`}, name = ${body.name ?? ctx.tx`name`},
        allows_decimal = ${body.allowsDecimal ?? ctx.tx`allows_decimal`}
      where id = ${id} returning id, code, name, allows_decimal, archived_at
    `) as unknown as UnitRow[];
    if (!rows[0]) throw new NotFoundError(`unit ${id} not found`);
    return toUnit(rows[0]);
  } catch (err) {
    asDbError(err);
  }
}
export async function archiveUnit(ctx: RouteContext, id: string): Promise<Unit> {
  const rows = (await ctx.tx`
    update units set archived_at = now() where id = ${id}
    returning id, code, name, allows_decimal, archived_at
  `) as unknown as UnitRow[];
  if (!rows[0]) throw new NotFoundError(`unit ${id} not found`);
  return toUnit(rows[0]);
}

type ConversionRow = {
  id: string;
  from_unit_id: string;
  to_unit_id: string;
  factor_milli: string;
  archived_at: string | null;
};
const toConversion = (r: ConversionRow): UnitConversion => ({
  id: r.id,
  fromUnitId: r.from_unit_id,
  toUnitId: r.to_unit_id,
  factorMilli: Number(r.factor_milli),
  archivedAt: iso(r.archived_at),
});

export async function listUnitConversions(ctx: RouteContext): Promise<UnitConversion[]> {
  const rows = (await ctx.tx`
    select id, from_unit_id, to_unit_id, factor_milli, archived_at
    from unit_conversions where archived_at is null limit 1000
  `) as unknown as ConversionRow[];
  return rows.map(toConversion);
}

export async function createUnitConversion(
  ctx: RouteContext,
  body: CreateUnitConversion,
): Promise<UnitConversion> {
  if (!(await enabled(ctx, "units-conversion"))) {
    throw new FeatureDisabledError("unit conversion", "units-conversion");
  }
  // Validate the whole resulting graph with the core rule (no cycles, positive
  // integer factors, no self-conversion) before inserting.
  const existing = await listUnitConversions(ctx);
  const result = validateUnitConversions([
    ...existing.map((c) => ({
      fromUnit: c.fromUnitId,
      toUnit: c.toUnitId,
      factorMilli: c.factorMilli,
    })),
    { fromUnit: body.fromUnitId, toUnit: body.toUnitId, factorMilli: body.factorMilli },
  ]);
  if (!result.ok) {
    throw new ApiError({
      status: 422,
      code: "invalid-conversion",
      title: "Unprocessable Entity",
      detail:
        result.reason === "cycle"
          ? `This conversion would create a cycle: ${result.cycle.join(" → ")}.`
          : `Invalid conversion (${result.reason}).`,
    });
  }
  try {
    const rows = (await ctx.tx`
      insert into unit_conversions (tenant_id, from_unit_id, to_unit_id, factor_milli)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${body.fromUnitId}, ${body.toUnitId}, ${body.factorMilli})
      returning id, from_unit_id, to_unit_id, factor_milli, archived_at
    `) as unknown as ConversionRow[];
    return toConversion(rows[0] as ConversionRow);
  } catch (err) {
    asDbError(err);
  }
}

export async function archiveUnitConversion(
  ctx: RouteContext,
  id: string,
): Promise<UnitConversion> {
  const rows = (await ctx.tx`
    update unit_conversions set archived_at = now() where id = ${id}
    returning id, from_unit_id, to_unit_id, factor_milli, archived_at
  `) as unknown as ConversionRow[];
  if (!rows[0]) throw new NotFoundError(`conversion ${id} not found`);
  return toConversion(rows[0]);
}

// =====================================================================
// Custom field definitions + validation
// =====================================================================

type CustomDefRow = {
  id: string;
  entity: "product" | "variant";
  key: string;
  label: string;
  field_type: CustomFieldDef["fieldType"];
  options: unknown;
  required: boolean;
  sort_order: number;
  archived_at: string | null;
};
const toCustomDef = (r: CustomDefRow): CustomFieldDef => ({
  id: r.id,
  entity: r.entity,
  key: r.key,
  label: r.label,
  fieldType: r.field_type,
  options: (r.options as string[]) ?? [],
  required: r.required,
  sortOrder: r.sort_order,
  archivedAt: iso(r.archived_at),
});

export async function listCustomFieldDefs(
  ctx: RouteContext,
  entity?: "product" | "variant",
): Promise<CustomFieldDef[]> {
  const rows = (await (entity
    ? ctx.tx`select id, entity, key, label, field_type, options, required, sort_order, archived_at
        from custom_field_defs where entity = ${entity} and archived_at is null order by sort_order asc`
    : ctx.tx`select id, entity, key, label, field_type, options, required, sort_order, archived_at
        from custom_field_defs where archived_at is null order by sort_order asc`)) as unknown as CustomDefRow[];
  return rows.map(toCustomDef);
}

export async function createCustomFieldDef(
  ctx: RouteContext,
  body: CreateCustomFieldDef,
): Promise<CustomFieldDef> {
  try {
    const rows = (await ctx.tx`
      insert into custom_field_defs (tenant_id, entity, key, label, field_type, options, required, sort_order)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${body.entity}, ${body.key}, ${body.label}, ${body.fieldType},
        ${ctx.tx.json((body.options ?? []) as never)}, ${body.required ?? false}, ${body.sortOrder ?? 0})
      returning id, entity, key, label, field_type, options, required, sort_order, archived_at
    `) as unknown as CustomDefRow[];
    return toCustomDef(rows[0] as CustomDefRow);
  } catch (err) {
    asDbError(err);
  }
}

export async function updateCustomFieldDef(
  ctx: RouteContext,
  id: string,
  body: UpdateCustomFieldDef,
): Promise<CustomFieldDef> {
  try {
    const rows = (await ctx.tx`
      update custom_field_defs set
        label = ${body.label ?? ctx.tx`label`},
        field_type = ${body.fieldType ?? ctx.tx`field_type`},
        options = ${body.options === undefined ? ctx.tx`options` : ctx.tx.json(body.options as never)},
        required = ${body.required ?? ctx.tx`required`},
        sort_order = ${body.sortOrder ?? ctx.tx`sort_order`}
      where id = ${id}
      returning id, entity, key, label, field_type, options, required, sort_order, archived_at
    `) as unknown as CustomDefRow[];
    if (!rows[0]) throw new NotFoundError(`custom field ${id} not found`);
    return toCustomDef(rows[0]);
  } catch (err) {
    asDbError(err);
  }
}

export async function archiveCustomFieldDef(
  ctx: RouteContext,
  id: string,
): Promise<CustomFieldDef> {
  const rows = (await ctx.tx`
    update custom_field_defs set archived_at = now() where id = ${id}
    returning id, entity, key, label, field_type, options, required, sort_order, archived_at
  `) as unknown as CustomDefRow[];
  if (!rows[0]) throw new NotFoundError(`custom field ${id} not found`);
  return toCustomDef(rows[0]);
}

/** Validate a `custom` JSONB map against the tenant's product/variant field defs. */
async function validateCustomValues(
  ctx: RouteContext,
  entity: "product" | "variant",
  values: Record<string, unknown>,
): Promise<void> {
  const defs = await listCustomFieldDefs(ctx, entity);
  const byKey = new Map(defs.map((d) => [d.key, d]));
  for (const def of defs) {
    const present = Object.hasOwn(values, def.key);
    if (def.required && (!present || values[def.key] === null || values[def.key] === "")) {
      throw new ApiError({
        status: 422,
        code: "custom-field-required",
        title: "Unprocessable Entity",
        detail: `Custom field '${def.key}' is required.`,
      });
    }
  }
  for (const [key, value] of Object.entries(values)) {
    const def = byKey.get(key);
    if (!def) {
      throw new ApiError({
        status: 422,
        code: "custom-field-unknown",
        title: "Unprocessable Entity",
        detail: `Unknown custom field '${key}'.`,
      });
    }
    if (value === null) continue;
    const ok =
      def.fieldType === "number"
        ? typeof value === "number"
        : def.fieldType === "boolean"
          ? typeof value === "boolean"
          : def.fieldType === "select"
            ? typeof value === "string" && def.options.includes(value)
            : typeof value === "string"; // text / date
    if (!ok) {
      throw new ApiError({
        status: 422,
        code: "custom-field-type",
        title: "Unprocessable Entity",
        detail: `Custom field '${key}' has the wrong type (expected ${def.fieldType}).`,
      });
    }
  }
}

// =====================================================================
// Products (+ pharmacy attributes)
// =====================================================================

type ProductRow = {
  id: string;
  sku: string;
  name: string;
  description: string | null;
  category_id: string | null;
  brand_id: string | null;
  tax_class_id: string | null;
  base_unit_id: string | null;
  track_serial: boolean;
  track_batch: boolean;
  sell_by_decimal: boolean;
  rx_only: boolean;
  controlled_schedule: string | null;
  warranty_months: number | null;
  warranty_type: Product["warrantyType"];
  custom: Record<string, unknown>;
  archived_at: string | null;
};
type PharmacyRow = {
  generic_name: string | null;
  strength: string | null;
  dosage_form: string | null;
  pack_size: string | null;
  nmra_registration_no: string | null;
  mrp: string | null;
  currency: string;
};
function toPharmacy(r: PharmacyRow | undefined): PharmacyAttributes | null {
  if (!r) return null;
  return {
    genericName: r.generic_name,
    strength: r.strength,
    dosageForm: r.dosage_form,
    packSize: r.pack_size,
    nmraRegistrationNo: r.nmra_registration_no,
    mrp: num(r.mrp),
    currency: r.currency,
  };
}
function toProduct(r: ProductRow, pharmacy: PharmacyAttributes | null): Product {
  return {
    id: r.id,
    sku: r.sku,
    name: r.name,
    description: r.description,
    categoryId: r.category_id,
    brandId: r.brand_id,
    taxClassId: r.tax_class_id,
    baseUnitId: r.base_unit_id,
    trackSerial: r.track_serial,
    trackBatch: r.track_batch,
    sellByDecimal: r.sell_by_decimal,
    rxOnly: r.rx_only,
    controlledSchedule: r.controlled_schedule,
    warrantyMonths: r.warranty_months,
    warrantyType: r.warranty_type,
    custom: r.custom ?? {},
    pharmacy,
    archivedAt: iso(r.archived_at),
  };
}

async function readPharmacy(
  ctx: RouteContext,
  productId: string,
): Promise<PharmacyAttributes | null> {
  const rows = (await ctx.tx`
    select generic_name, strength, dosage_form, pack_size, nmra_registration_no, mrp, currency
    from pharmacy_attributes where product_id = ${productId}
  `) as unknown as PharmacyRow[];
  return toPharmacy(rows[0]);
}

export async function getProduct(ctx: RouteContext, id: string): Promise<Product> {
  const rows = (await ctx.tx`
    select * from products where id = ${id}
  `) as unknown as ProductRow[];
  if (!rows[0]) throw new NotFoundError(`product ${id} not found`);
  return toProduct(rows[0], await readPharmacy(ctx, id));
}

export interface ListProductsArgs {
  limit: number;
  offset: number;
  includeArchived: boolean;
}
export async function listProducts(
  ctx: RouteContext,
  args: ListProductsArgs,
): Promise<{ products: Product[]; total: number }> {
  const whereArchived = args.includeArchived ? ctx.tx`true` : ctx.tx`archived_at is null`;
  const totalRows = (await ctx.tx`
    select count(*)::int as n from products where ${whereArchived}
  `) as unknown as { n: number }[];
  const rows = (await ctx.tx`
    select * from products where ${whereArchived}
    order by name asc limit ${args.limit} offset ${args.offset}
  `) as unknown as ProductRow[];
  // Batch-read pharmacy attributes for the page (avoid N+1).
  const ids = rows.map((r) => r.id);
  const pharmacyByProduct = new Map<string, PharmacyAttributes>();
  if (ids.length > 0) {
    const pharmRows = (await ctx.tx`
      select product_id, generic_name, strength, dosage_form, pack_size,
        nmra_registration_no, mrp, currency
      from pharmacy_attributes where product_id in ${ctx.tx(ids)}
    `) as unknown as (PharmacyRow & { product_id: string })[];
    for (const p of pharmRows)
      pharmacyByProduct.set(p.product_id, toPharmacy(p) as PharmacyAttributes);
  }
  return {
    products: rows.map((r) => toProduct(r, pharmacyByProduct.get(r.id) ?? null)),
    total: totalRows[0]?.n ?? 0,
  };
}

/** Gate the product flags/fields against the enabled modules. */
async function assertProductFeatures(ctx: RouteContext, body: UpdateProduct): Promise<void> {
  if (body.trackSerial && !(await enabled(ctx, "serials-warranty")))
    throw new FeatureDisabledError("trackSerial", "serials-warranty");
  if (
    (body.warrantyMonths != null ||
      body.warrantyType === "manufacturer" ||
      body.warrantyType === "seller") &&
    !(await enabled(ctx, "serials-warranty"))
  )
    throw new FeatureDisabledError("warranty", "serials-warranty");
  if (body.trackBatch && !(await enabled(ctx, "batches-expiry")))
    throw new FeatureDisabledError("trackBatch", "batches-expiry");
  if (body.sellByDecimal && !(await enabled(ctx, "units-conversion")))
    throw new FeatureDisabledError("sellByDecimal", "units-conversion");
  if (body.pharmacy && !(await enabled(ctx, "pharmacy")))
    throw new FeatureDisabledError("pharmacy attributes", "pharmacy");
}

/**
 * Require pharmacy attributes when the pharmacy module is on and the product is
 * in a medicine category (regulatory PH-1/PH-2). MRP is required too — it is the
 * cap enforced at sale.
 */
async function assertPharmacyRequirement(
  ctx: RouteContext,
  categoryId: string | null | undefined,
  pharmacy: PharmacyAttributes | null | undefined,
): Promise<void> {
  if (!categoryId) return;
  if (!(await enabled(ctx, "pharmacy"))) return;
  const rows = (await ctx.tx`
    select is_medicine from categories where id = ${categoryId}
  `) as unknown as { is_medicine: boolean }[];
  if (!rows[0]?.is_medicine) return;
  if (!pharmacy || pharmacy.mrp == null) {
    throw new ApiError({
      status: 422,
      code: "pharmacy-attributes-required",
      title: "Unprocessable Entity",
      detail: "A medicine product requires pharmacy attributes including an MRP.",
    });
  }
}

async function upsertPharmacy(
  ctx: RouteContext,
  productId: string,
  p: PharmacyAttributes,
): Promise<void> {
  await ctx.tx`
    insert into pharmacy_attributes (tenant_id, product_id, generic_name, strength,
      dosage_form, pack_size, nmra_registration_no, mrp, currency)
    values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${productId},
      ${p.genericName ?? null}, ${p.strength ?? null}, ${p.dosageForm ?? null},
      ${p.packSize ?? null}, ${p.nmraRegistrationNo ?? null}, ${p.mrp ?? null}, ${p.currency ?? "LKR"})
    on conflict (tenant_id, product_id) do update set
      generic_name = excluded.generic_name, strength = excluded.strength,
      dosage_form = excluded.dosage_form, pack_size = excluded.pack_size,
      nmra_registration_no = excluded.nmra_registration_no, mrp = excluded.mrp,
      currency = excluded.currency, updated_at = now()
  `;
}

export async function createProduct(ctx: RouteContext, body: CreateProduct): Promise<Product> {
  await assertProductFeatures(ctx, body);
  await assertPharmacyRequirement(ctx, body.categoryId ?? null, body.pharmacy ?? null);
  await validateCustomValues(ctx, "product", body.custom ?? {});

  let product: Product;
  try {
    const rows = (await ctx.tx`
      insert into products (tenant_id, sku, name, description, category_id, brand_id,
        tax_class_id, base_unit_id, track_serial, track_batch, sell_by_decimal, rx_only,
        controlled_schedule, warranty_months, warranty_type, custom)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid,
        ${body.sku}, ${body.name}, ${body.description ?? null}, ${body.categoryId ?? null},
        ${body.brandId ?? null}, ${body.taxClassId ?? null}, ${body.baseUnitId ?? null},
        ${body.trackSerial ?? false}, ${body.trackBatch ?? false}, ${body.sellByDecimal ?? false},
        ${body.rxOnly ?? false}, ${body.controlledSchedule ?? null}, ${body.warrantyMonths ?? null},
        ${body.warrantyType ?? "none"}, ${ctx.tx.json((body.custom ?? {}) as never)})
      returning *
    `) as unknown as ProductRow[];
    const row = rows[0] as ProductRow;
    if (body.pharmacy) await upsertPharmacy(ctx, row.id, body.pharmacy);
    // Every product gets a default variant so it is sellable even without the
    // variants module (a simple product = one variant).
    await ctx.tx`
      insert into variants (tenant_id, product_id, sku, is_default)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${row.id}, ${body.sku}, true)
    `;
    product = toProduct(row, await readPharmacy(ctx, row.id));
  } catch (err) {
    asDbError(err);
  }
  await enqueueOutbox(ctx.tx, PRODUCT_CREATED, { id: product.id, sku: product.sku });
  return product;
}

export async function updateProduct(
  ctx: RouteContext,
  id: string,
  body: UpdateProduct,
): Promise<Product> {
  const current = await getProduct(ctx, id);
  await assertProductFeatures(ctx, body);
  const nextCategory = body.categoryId === undefined ? current.categoryId : body.categoryId;
  const nextPharmacy = body.pharmacy === undefined ? current.pharmacy : body.pharmacy;
  await assertPharmacyRequirement(ctx, nextCategory, nextPharmacy);
  if (body.custom !== undefined) await validateCustomValues(ctx, "product", body.custom);

  try {
    const rows = (await ctx.tx`
      update products set
        sku = ${body.sku ?? ctx.tx`sku`},
        name = ${body.name ?? ctx.tx`name`},
        description = ${body.description === undefined ? ctx.tx`description` : (body.description ?? null)},
        category_id = ${body.categoryId === undefined ? ctx.tx`category_id` : (body.categoryId ?? null)},
        brand_id = ${body.brandId === undefined ? ctx.tx`brand_id` : (body.brandId ?? null)},
        tax_class_id = ${body.taxClassId === undefined ? ctx.tx`tax_class_id` : (body.taxClassId ?? null)},
        base_unit_id = ${body.baseUnitId === undefined ? ctx.tx`base_unit_id` : (body.baseUnitId ?? null)},
        track_serial = ${body.trackSerial ?? ctx.tx`track_serial`},
        track_batch = ${body.trackBatch ?? ctx.tx`track_batch`},
        sell_by_decimal = ${body.sellByDecimal ?? ctx.tx`sell_by_decimal`},
        rx_only = ${body.rxOnly ?? ctx.tx`rx_only`},
        controlled_schedule = ${body.controlledSchedule === undefined ? ctx.tx`controlled_schedule` : (body.controlledSchedule ?? null)},
        warranty_months = ${body.warrantyMonths === undefined ? ctx.tx`warranty_months` : (body.warrantyMonths ?? null)},
        warranty_type = ${body.warrantyType ?? ctx.tx`warranty_type`},
        custom = ${body.custom === undefined ? ctx.tx`custom` : ctx.tx.json(body.custom as never)}
      where id = ${id}
      returning *
    `) as unknown as ProductRow[];
    if (body.pharmacy) await upsertPharmacy(ctx, id, body.pharmacy);
    const product = toProduct(rows[0] as ProductRow, await readPharmacy(ctx, id));
    await enqueueOutbox(ctx.tx, PRODUCT_UPDATED, { id: product.id });
    return product;
  } catch (err) {
    asDbError(err);
  }
}

export async function archiveProduct(ctx: RouteContext, id: string): Promise<Product> {
  await getProduct(ctx, id);
  const rows = (await ctx.tx`
    update products set archived_at = now() where id = ${id}
    returning *
  `) as unknown as ProductRow[];
  await enqueueOutbox(ctx.tx, PRODUCT_ARCHIVED, { id });
  return toProduct(rows[0] as ProductRow, await readPharmacy(ctx, id));
}

// =====================================================================
// Variants
// =====================================================================

type VariantRow = {
  id: string;
  product_id: string;
  sku: string;
  name: string | null;
  attributes: Record<string, unknown>;
  is_default: boolean;
  archived_at: string | null;
};
const toVariant = (r: VariantRow): Variant => ({
  id: r.id,
  productId: r.product_id,
  sku: r.sku,
  name: r.name,
  attributes: r.attributes ?? {},
  isDefault: r.is_default,
  archivedAt: iso(r.archived_at),
});

export async function listVariants(ctx: RouteContext, productId: string): Promise<Variant[]> {
  const rows = (await ctx.tx`
    select id, product_id, sku, name, attributes, is_default, archived_at
    from variants where product_id = ${productId} order by is_default desc, sku asc
  `) as unknown as VariantRow[];
  return rows.map(toVariant);
}

export async function createVariant(ctx: RouteContext, body: CreateVariant): Promise<Variant> {
  if (!(await enabled(ctx, "variants"))) throw new FeatureDisabledError("variants", "variants");
  try {
    const rows = (await ctx.tx`
      insert into variants (tenant_id, product_id, sku, name, attributes, is_default)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${body.productId},
        ${body.sku}, ${body.name ?? null}, ${ctx.tx.json((body.attributes ?? {}) as never)},
        ${body.isDefault ?? false})
      returning id, product_id, sku, name, attributes, is_default, archived_at
    `) as unknown as VariantRow[];
    return toVariant(rows[0] as VariantRow);
  } catch (err) {
    asDbError(err);
  }
}

export async function updateVariant(
  ctx: RouteContext,
  id: string,
  body: UpdateVariant,
): Promise<Variant> {
  try {
    const rows = (await ctx.tx`
      update variants set
        sku = ${body.sku ?? ctx.tx`sku`},
        name = ${body.name === undefined ? ctx.tx`name` : (body.name ?? null)},
        attributes = ${body.attributes === undefined ? ctx.tx`attributes` : ctx.tx.json(body.attributes as never)},
        is_default = ${body.isDefault ?? ctx.tx`is_default`}
      where id = ${id}
      returning id, product_id, sku, name, attributes, is_default, archived_at
    `) as unknown as VariantRow[];
    if (!rows[0]) throw new NotFoundError(`variant ${id} not found`);
    return toVariant(rows[0]);
  } catch (err) {
    asDbError(err);
  }
}

export async function archiveVariant(ctx: RouteContext, id: string): Promise<Variant> {
  const rows = (await ctx.tx`
    update variants set archived_at = now() where id = ${id}
    returning id, product_id, sku, name, attributes, is_default, archived_at
  `) as unknown as VariantRow[];
  if (!rows[0]) throw new NotFoundError(`variant ${id} not found`);
  return toVariant(rows[0]);
}

// =====================================================================
// Barcodes
// =====================================================================

type BarcodeRow = {
  id: string;
  variant_id: string;
  unit_id: string | null;
  code: string;
  symbology: Barcode["symbology"];
  is_primary: boolean;
};
const toBarcode = (r: BarcodeRow): Barcode => ({
  id: r.id,
  variantId: r.variant_id,
  unitId: r.unit_id,
  code: r.code,
  symbology: r.symbology,
  isPrimary: r.is_primary,
});

export async function listBarcodes(ctx: RouteContext, variantId: string): Promise<Barcode[]> {
  const rows = (await ctx.tx`
    select id, variant_id, unit_id, code, symbology, is_primary
    from barcodes where variant_id = ${variantId} order by is_primary desc, code asc
  `) as unknown as BarcodeRow[];
  return rows.map(toBarcode);
}

export async function createBarcode(ctx: RouteContext, body: CreateBarcode): Promise<Barcode> {
  const parsed = parseBarcode(body.code);
  try {
    const rows = (await ctx.tx`
      insert into barcodes (tenant_id, variant_id, unit_id, code, symbology, is_primary)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${body.variantId},
        ${body.unitId ?? null}, ${parsed.value}, ${parsed.symbology}, ${body.isPrimary ?? false})
      returning id, variant_id, unit_id, code, symbology, is_primary
    `) as unknown as BarcodeRow[];
    return toBarcode(rows[0] as BarcodeRow);
  } catch (err) {
    asDbError(err);
  }
}

export async function deleteBarcode(ctx: RouteContext, id: string): Promise<void> {
  const rows = (await ctx.tx`
    delete from barcodes where id = ${id} returning id
  `) as unknown as { id: string }[];
  if (!rows[0]) throw new NotFoundError(`barcode ${id} not found`);
}

/** The tenant's internal EAN-13 prefix (configurable later; 200 for now). */
const INTERNAL_PREFIX = "200";

/**
 * Generate and store an internal EAN-13 for a variant. The sequence starts after
 * the current count of internal barcodes; on the rare collision it retries with
 * the next sequence (bounded). Uses @comdigit/core so the code is identical
 * offline.
 */
export async function generateBarcode(
  ctx: RouteContext,
  body: { variantId: string; unitId?: string | null | undefined; isPrimary?: boolean | undefined },
): Promise<Barcode> {
  const countRows = (await ctx.tx`
    select count(*)::int as n from barcodes where code like ${`${INTERNAL_PREFIX}%`}
  `) as unknown as { n: number }[];
  let sequence = (countRows[0]?.n ?? 0) + 1;
  for (let attempt = 0; attempt < 50; attempt++) {
    const code = generateInternalBarcode({ prefix: INTERNAL_PREFIX, sequence });
    try {
      const rows = (await ctx.tx`
        insert into barcodes (tenant_id, variant_id, unit_id, code, symbology, is_primary)
        values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${body.variantId},
          ${body.unitId ?? null}, ${code}, 'ean13', ${body.isPrimary ?? false})
        returning id, variant_id, unit_id, code, symbology, is_primary
      `) as unknown as BarcodeRow[];
      return toBarcode(rows[0] as BarcodeRow);
    } catch (err) {
      const e = err as { code?: string; constraint_name?: string };
      if (e?.code === "23505" && (e.constraint_name ?? "").includes("barcodes_tenant_code")) {
        sequence++;
        continue;
      }
      asDbError(err);
    }
  }
  throw new ConflictError("Could not allocate an internal barcode; try again.");
}

export interface ResolvedBarcode {
  symbology: Barcode["symbology"];
  value: string;
  internal: boolean;
  checkDigitValid: boolean;
  match: { barcode: Barcode; variant: Variant; product: Product } | null;
}

/** Classify a scanned code and resolve it to its variant+product, if known. */
export async function resolveBarcode(ctx: RouteContext, code: string): Promise<ResolvedBarcode> {
  const parsed = parseBarcode(code);
  const rows = (await ctx.tx`
    select id, variant_id, unit_id, code, symbology, is_primary
    from barcodes where code = ${parsed.value}
  `) as unknown as BarcodeRow[];
  let match: ResolvedBarcode["match"] = null;
  if (rows[0]) {
    const barcode = toBarcode(rows[0]);
    const variants = (await ctx.tx`
      select id, product_id, sku, name, attributes, is_default, archived_at
      from variants where id = ${barcode.variantId}
    `) as unknown as VariantRow[];
    if (variants[0]) {
      const variant = toVariant(variants[0]);
      const product = await getProduct(ctx, variant.productId);
      match = { barcode, variant, product };
    }
  }
  return {
    symbology: parsed.symbology,
    value: parsed.value,
    internal: parsed.internal,
    checkDigitValid: parsed.checkDigitValid,
    match,
  };
}

// =====================================================================
// Search
// =====================================================================

export async function searchProducts(
  ctx: RouteContext,
  q: string,
  limit: number,
): Promise<{ id: string; sku: string; name: string; rank: number }[]> {
  // Search the stored, lower+unaccented `search_text` column with a leakproof
  // LIKE and a single bound `%q%` pattern — the only shape that uses the pg_trgm
  // GIN index under FORCE RLS (see 0009_catalog.sql / applySearchLeakproof). The
  // query is lowercased to match the column; accent-folding applies to the stored
  // text (so ASCII queries match accented names). Rank by trigram similarity.
  const norm = q.toLowerCase();
  // Escape LIKE metacharacters so a query containing % _ or \ matches them
  // literally rather than acting as wildcards (default backslash escape char).
  const pattern = `%${norm.replace(/[\\%_]/g, "\\$&")}%`;
  const rows = (await ctx.tx`
    select id, sku, name, similarity(search_text, ${norm}) as rank
    from products
    where archived_at is null and search_text like ${pattern}
    order by rank desc, name asc
    limit ${limit}
  `) as unknown as { id: string; sku: string; name: string; rank: string }[];
  return rows.map((r) => ({ id: r.id, sku: r.sku, name: r.name, rank: Number(r.rank) }));
}

// =====================================================================
// Product images
// =====================================================================

type ImageRow = {
  id: string;
  product_id: string;
  storage_key: string;
  content_type: string;
  byte_size: number;
  width: number | null;
  height: number | null;
  sort_order: number;
  is_primary: boolean;
};
const toImage = (r: ImageRow) => ({
  id: r.id,
  productId: r.product_id,
  storageKey: r.storage_key,
  contentType: r.content_type,
  byteSize: r.byte_size,
  width: r.width,
  height: r.height,
  sortOrder: r.sort_order,
  isPrimary: r.is_primary,
});

export async function listProductImages(ctx: RouteContext, productId: string) {
  const rows = (await ctx.tx`
    select id, product_id, storage_key, content_type, byte_size, width, height, sort_order, is_primary
    from product_images where product_id = ${productId} order by sort_order asc
  `) as unknown as ImageRow[];
  return rows.map(toImage);
}

/**
 * Validate, sniff and store an uploaded image. SVG and any non-raster payload are
 * rejected (the bytes are sniffed, not trusted from a header); the size and
 * dimensions are capped. Only after the bytes pass does a DB row get written.
 */
export async function uploadProductImage(
  ctx: RouteContext,
  store: ImageStore,
  body: { productId: string; dataBase64: string; isPrimary?: boolean | undefined },
) {
  await getProduct(ctx, body.productId); // 404 if not this tenant's product

  let bytes: Uint8Array;
  try {
    bytes = new Uint8Array(Buffer.from(body.dataBase64, "base64"));
  } catch {
    throw new BadRequestError("Image payload is not valid base64.");
  }
  if (bytes.byteLength === 0) throw new BadRequestError("Empty image payload.");
  if (bytes.byteLength > MAX_IMAGE_BYTES) {
    throw new ApiError({
      status: 413,
      code: "image-too-large",
      title: "Payload Too Large",
      detail: `Image exceeds the ${MAX_IMAGE_BYTES} byte limit.`,
    });
  }

  const sniffed = sniffImage(bytes);
  if (!sniffed) {
    throw new ApiError({
      status: 415,
      code: "unsupported-image",
      title: "Unsupported Media Type",
      detail:
        "Only JPEG, PNG, GIF and WebP images are accepted (SVG and other files are rejected).",
    });
  }
  // Reject when dimensions are unreadable as well as when they exceed the cap: a
  // null here means the header could not be parsed, so the decompression-bomb
  // guard cannot be satisfied and the image must not be trusted.
  if (
    sniffed.width == null ||
    sniffed.height == null ||
    sniffed.width > MAX_IMAGE_DIMENSION ||
    sniffed.height > MAX_IMAGE_DIMENSION
  ) {
    throw new ApiError({
      status: 422,
      code: "image-dimensions",
      title: "Unprocessable Entity",
      detail: `Image dimensions are unreadable or exceed ${MAX_IMAGE_DIMENSION}px.`,
    });
  }

  const stored = await store.put(ctx.tenantId, bytes, sniffed.contentType);
  try {
    const rows = (await ctx.tx`
      insert into product_images (tenant_id, product_id, storage_key, content_type, byte_size,
        width, height, is_primary)
      values (nullif(current_setting('app.tenant_id', true), '')::uuid, ${body.productId},
        ${stored.key}, ${stored.contentType}, ${stored.byteSize}, ${sniffed.width},
        ${sniffed.height}, ${body.isPrimary ?? false})
      returning id, product_id, storage_key, content_type, byte_size, width, height, sort_order, is_primary
    `) as unknown as ImageRow[];
    return toImage(rows[0] as ImageRow);
  } catch (err) {
    // The blob is already in the store; drop it so a failed insert leaves no orphan.
    await store.delete(stored.key).catch(() => {});
    asDbError(err);
  }
}

export async function deleteProductImage(
  ctx: RouteContext,
  store: ImageStore,
  id: string,
): Promise<void> {
  const rows = (await ctx.tx`
    delete from product_images where id = ${id} returning storage_key
  `) as unknown as { storage_key: string }[];
  if (!rows[0]) throw new NotFoundError(`image ${id} not found`);
  await store.delete(rows[0].storage_key);
}
