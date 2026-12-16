import { z } from "zod";

/**
 * Catalog DTOs (T13), shared by the API and its clients/SDK. Cover categories,
 * brands, tax classes, units + conversions, products, variants, barcodes,
 * pharmacy attributes, custom-field definitions, product images, search and the
 * barcode utilities. Prices (T14), stock (T17) and the admin UI (T15) are out of
 * scope. Value sets mirror the Postgres enums in migrations/0009_catalog.sql.
 *
 * Money (MRP) and conversion factors are integers in **minor units** / **milli
 * units** (ADR-0008) carried as JSON-safe integers (never a float).
 */

export const ResourceParams = z.object({ id: z.string().uuid() });
export type ResourceParams = z.infer<typeof ResourceParams>;

const name = z.string().min(1).max(200);
const code = z.string().min(1).max(64);

// --- Categories ------------------------------------------------------------

export const Category = z.object({
  id: z.string().uuid(),
  parentId: z.string().uuid().nullable(),
  code: z.string(),
  name: z.string(),
  isMedicine: z.boolean(),
  sortOrder: z.number().int(),
  archivedAt: z.string().nullable(),
});
export type Category = z.infer<typeof Category>;

export const CreateCategory = z.object({
  parentId: z.string().uuid().nullable().optional(),
  code,
  name,
  isMedicine: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});
export type CreateCategory = z.infer<typeof CreateCategory>;

export const UpdateCategory = CreateCategory.partial();
export type UpdateCategory = z.infer<typeof UpdateCategory>;

export const CategoryResponse = z.object({ category: Category });
export const ListCategoriesResponse = z.object({ categories: z.array(Category) });

// --- Brands ----------------------------------------------------------------

export const Brand = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  archivedAt: z.string().nullable(),
});
export type Brand = z.infer<typeof Brand>;

export const CreateBrand = z.object({ code, name });
export type CreateBrand = z.infer<typeof CreateBrand>;
export const UpdateBrand = CreateBrand.partial();
export type UpdateBrand = z.infer<typeof UpdateBrand>;
export const BrandResponse = z.object({ brand: Brand });
export const ListBrandsResponse = z.object({ brands: z.array(Brand) });

// --- Tax classes -----------------------------------------------------------

export const TaxClass = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  archivedAt: z.string().nullable(),
});
export type TaxClass = z.infer<typeof TaxClass>;

export const CreateTaxClass = z.object({ code, name });
export type CreateTaxClass = z.infer<typeof CreateTaxClass>;
export const UpdateTaxClass = CreateTaxClass.partial();
export type UpdateTaxClass = z.infer<typeof UpdateTaxClass>;
export const TaxClassResponse = z.object({ taxClass: TaxClass });
export const ListTaxClassesResponse = z.object({ taxClasses: z.array(TaxClass) });

// --- Units -----------------------------------------------------------------

export const Unit = z.object({
  id: z.string().uuid(),
  code: z.string(),
  name: z.string(),
  allowsDecimal: z.boolean(),
  archivedAt: z.string().nullable(),
});
export type Unit = z.infer<typeof Unit>;

export const CreateUnit = z.object({ code, name, allowsDecimal: z.boolean().optional() });
export type CreateUnit = z.infer<typeof CreateUnit>;
export const UpdateUnit = CreateUnit.partial();
export type UpdateUnit = z.infer<typeof UpdateUnit>;
export const UnitResponse = z.object({ unit: Unit });
export const ListUnitsResponse = z.object({ units: z.array(Unit) });

// --- Unit conversions ------------------------------------------------------

export const UnitConversion = z.object({
  id: z.string().uuid(),
  fromUnitId: z.string().uuid(),
  toUnitId: z.string().uuid(),
  /** 1 fromUnit = factorMilli/1000 toUnit (positive integer, milli units). */
  factorMilli: z.number().int().positive(),
  archivedAt: z.string().nullable(),
});
export type UnitConversion = z.infer<typeof UnitConversion>;

export const CreateUnitConversion = z.object({
  fromUnitId: z.string().uuid(),
  toUnitId: z.string().uuid(),
  factorMilli: z.number().int().positive(),
});
export type CreateUnitConversion = z.infer<typeof CreateUnitConversion>;
export const UnitConversionResponse = z.object({ conversion: UnitConversion });
export const ListUnitConversionsResponse = z.object({ conversions: z.array(UnitConversion) });

// --- Pharmacy attributes ---------------------------------------------------

export const PharmacyAttributes = z.object({
  genericName: z.string().max(200).nullable().optional(),
  strength: z.string().max(100).nullable().optional(),
  dosageForm: z.string().max(100).nullable().optional(),
  packSize: z.string().max(100).nullable().optional(),
  nmraRegistrationNo: z.string().max(100).nullable().optional(),
  /** Maximum retail price in minor units (selling above it is blocked, PH-2). */
  mrp: z.number().int().nonnegative().nullable().optional(),
  currency: z.string().length(3).optional(),
});
export type PharmacyAttributes = z.infer<typeof PharmacyAttributes>;

// --- Products --------------------------------------------------------------

export const WarrantyType = z.enum(["none", "manufacturer", "seller"]);
export type WarrantyType = z.infer<typeof WarrantyType>;

export const Product = z.object({
  id: z.string().uuid(),
  sku: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  categoryId: z.string().uuid().nullable(),
  brandId: z.string().uuid().nullable(),
  taxClassId: z.string().uuid().nullable(),
  baseUnitId: z.string().uuid().nullable(),
  trackSerial: z.boolean(),
  trackBatch: z.boolean(),
  sellByDecimal: z.boolean(),
  rxOnly: z.boolean(),
  controlledSchedule: z.string().nullable(),
  warrantyMonths: z.number().int().nullable(),
  warrantyType: WarrantyType,
  custom: z.record(z.string(), z.unknown()),
  pharmacy: PharmacyAttributes.nullable(),
  archivedAt: z.string().nullable(),
});
export type Product = z.infer<typeof Product>;

export const CreateProduct = z.object({
  sku: z.string().min(1).max(100),
  name,
  description: z.string().max(2000).nullable().optional(),
  categoryId: z.string().uuid().nullable().optional(),
  brandId: z.string().uuid().nullable().optional(),
  taxClassId: z.string().uuid().nullable().optional(),
  baseUnitId: z.string().uuid().nullable().optional(),
  trackSerial: z.boolean().optional(),
  trackBatch: z.boolean().optional(),
  sellByDecimal: z.boolean().optional(),
  rxOnly: z.boolean().optional(),
  controlledSchedule: z.string().max(50).nullable().optional(),
  warrantyMonths: z.number().int().nonnegative().nullable().optional(),
  warrantyType: WarrantyType.optional(),
  custom: z.record(z.string(), z.unknown()).optional(),
  /** Pharmacy attributes; required when pharmacy is on and the category is medicine. */
  pharmacy: PharmacyAttributes.nullable().optional(),
});
export type CreateProduct = z.infer<typeof CreateProduct>;

export const UpdateProduct = CreateProduct.partial();
export type UpdateProduct = z.infer<typeof UpdateProduct>;

export const ProductResponse = z.object({ product: Product });
export const ListProductsResponse = z.object({
  products: z.array(Product),
  total: z.number().int(),
});

export const ListProductsQuery = z.object({
  limit: z.coerce.number().int().min(1).max(200).optional(),
  offset: z.coerce.number().int().min(0).optional(),
  includeArchived: z.coerce.boolean().optional(),
});

// --- Variants --------------------------------------------------------------

export const Variant = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  sku: z.string(),
  name: z.string().nullable(),
  attributes: z.record(z.string(), z.unknown()),
  isDefault: z.boolean(),
  archivedAt: z.string().nullable(),
});
export type Variant = z.infer<typeof Variant>;

export const CreateVariant = z.object({
  productId: z.string().uuid(),
  sku: z.string().min(1).max(100),
  name: z.string().max(200).nullable().optional(),
  attributes: z.record(z.string(), z.unknown()).optional(),
  isDefault: z.boolean().optional(),
});
export type CreateVariant = z.infer<typeof CreateVariant>;
export const UpdateVariant = CreateVariant.omit({ productId: true }).partial();
export type UpdateVariant = z.infer<typeof UpdateVariant>;
export const VariantResponse = z.object({ variant: Variant });
export const ListVariantsResponse = z.object({ variants: z.array(Variant) });
export const ListVariantsQuery = z.object({ productId: z.string().uuid() });

// --- Barcodes --------------------------------------------------------------

export const Symbology = z.enum(["ean13", "ean8", "upca", "code128"]);
export type Symbology = z.infer<typeof Symbology>;

export const Barcode = z.object({
  id: z.string().uuid(),
  variantId: z.string().uuid(),
  unitId: z.string().uuid().nullable(),
  code: z.string(),
  symbology: Symbology,
  isPrimary: z.boolean(),
});
export type Barcode = z.infer<typeof Barcode>;

export const CreateBarcode = z.object({
  variantId: z.string().uuid(),
  unitId: z.string().uuid().nullable().optional(),
  code: z.string().min(1).max(128),
  isPrimary: z.boolean().optional(),
});
export type CreateBarcode = z.infer<typeof CreateBarcode>;
export const BarcodeResponse = z.object({ barcode: Barcode });
export const ListBarcodesResponse = z.object({ barcodes: z.array(Barcode) });
export const ListBarcodesQuery = z.object({ variantId: z.string().uuid() });

/** Generate an internal EAN-13 for the tenant (prefix 2xx + check digit). */
export const GenerateBarcodeBody = z.object({
  variantId: z.string().uuid(),
  unitId: z.string().uuid().nullable().optional(),
  isPrimary: z.boolean().optional(),
});
export const GenerateBarcodeResponse = z.object({ barcode: Barcode });

/** Resolve a scanned/typed code to its variant (and parse metadata). */
export const ResolveBarcodeQuery = z.object({ code: z.string().min(1).max(128) });
export const ResolveBarcodeResponse = z.object({
  symbology: Symbology,
  value: z.string(),
  internal: z.boolean(),
  checkDigitValid: z.boolean(),
  /** The matching barcode + variant + product, or null when unknown. */
  match: z.object({ barcode: Barcode, variant: Variant, product: Product }).nullable(),
});

// --- Custom field definitions ----------------------------------------------

export const CustomFieldEntity = z.enum(["product", "variant"]);
export const CustomFieldType = z.enum(["text", "number", "boolean", "select", "date"]);

export const CustomFieldDef = z.object({
  id: z.string().uuid(),
  entity: CustomFieldEntity,
  key: z.string(),
  label: z.string(),
  fieldType: CustomFieldType,
  options: z.array(z.string()),
  required: z.boolean(),
  sortOrder: z.number().int(),
  archivedAt: z.string().nullable(),
});
export type CustomFieldDef = z.infer<typeof CustomFieldDef>;

export const CreateCustomFieldDef = z.object({
  entity: CustomFieldEntity,
  key: z
    .string()
    .min(1)
    .max(64)
    .regex(/^[a-zA-Z][a-zA-Z0-9_]*$/, "key must be an identifier"),
  label: z.string().min(1).max(200),
  fieldType: CustomFieldType,
  options: z.array(z.string()).optional(),
  required: z.boolean().optional(),
  sortOrder: z.number().int().optional(),
});
export type CreateCustomFieldDef = z.infer<typeof CreateCustomFieldDef>;
export const UpdateCustomFieldDef = CreateCustomFieldDef.omit({
  entity: true,
  key: true,
}).partial();
export type UpdateCustomFieldDef = z.infer<typeof UpdateCustomFieldDef>;
export const CustomFieldDefResponse = z.object({ def: CustomFieldDef });
export const ListCustomFieldDefsResponse = z.object({ defs: z.array(CustomFieldDef) });

// --- Product images --------------------------------------------------------

export const ProductImage = z.object({
  id: z.string().uuid(),
  productId: z.string().uuid(),
  storageKey: z.string(),
  contentType: z.string(),
  byteSize: z.number().int(),
  width: z.number().int().nullable(),
  height: z.number().int().nullable(),
  sortOrder: z.number().int(),
  isPrimary: z.boolean(),
});
export type ProductImage = z.infer<typeof ProductImage>;

/** Image upload: base64-encoded bytes + the claimed content type (sniffed server-side). */
export const UploadImageBody = z.object({
  productId: z.string().uuid(),
  /** Base64 (standard) of the raw image bytes. */
  dataBase64: z.string().min(1),
  isPrimary: z.boolean().optional(),
});
export const ProductImageResponse = z.object({ image: ProductImage });
export const ListProductImagesResponse = z.object({ images: z.array(ProductImage) });
export const ListProductImagesQuery = z.object({ productId: z.string().uuid() });

// --- Search ----------------------------------------------------------------

export const SearchQuery = z.object({
  q: z.string().min(1).max(100),
  limit: z.coerce.number().int().min(1).max(100).optional(),
});
export const SearchResultItem = z.object({
  id: z.string().uuid(),
  sku: z.string(),
  name: z.string(),
  rank: z.number(),
});
export const SearchResponse = z.object({ results: z.array(SearchResultItem) });

// --- Shared ----------------------------------------------------------------

/** Confirms an outbox event enqueued in the same transaction. */
export const CreatedEvent = z.object({ topic: z.string() });
