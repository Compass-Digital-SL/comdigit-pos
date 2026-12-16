import {
  BarcodeResponse,
  BrandResponse,
  CategoryResponse,
  CreateBarcode,
  CreateBrand,
  CreateCategory,
  CreateCustomFieldDef,
  CreateProduct,
  CreateTaxClass,
  CreateUnit,
  CreateUnitConversion,
  CreateVariant,
  CustomFieldDefResponse,
  GenerateBarcodeBody,
  GenerateBarcodeResponse,
  ListBarcodesQuery,
  ListBarcodesResponse,
  ListBrandsResponse,
  ListCategoriesResponse,
  ListCustomFieldDefsResponse,
  ListProductImagesQuery,
  ListProductImagesResponse,
  ListProductsQuery,
  ListProductsResponse,
  ListTaxClassesResponse,
  ListUnitConversionsResponse,
  ListUnitsResponse,
  ListVariantsQuery,
  ListVariantsResponse,
  ProductImageResponse,
  ProductResponse,
  ResolveBarcodeQuery,
  ResolveBarcodeResponse,
  ResourceParams,
  SearchQuery,
  SearchResponse,
  TaxClassResponse,
  UnitConversionResponse,
  UnitResponse,
  UpdateBrand,
  UpdateCategory,
  UpdateCustomFieldDef,
  UpdateProduct,
  UpdateTaxClass,
  UpdateUnit,
  UpdateVariant,
  UploadImageBody,
  VariantResponse,
} from "@comdigit/contracts";
import { type AnyRouteDef, defineRoute } from "../../registry/define-route.js";
import * as svc from "./service.js";

/**
 * The `catalog` module's routes (T13). The catalogue is always-on, so there is
 * no module guard on these; reads require `catalog.read`, writes `catalog.manage`
 * (T09 enforces). Every route declares its module, permission, rate class and
 * request/response schemas. Advanced fields are gated inside the service by the
 * enabled modules (variants, units-conversion, serials-warranty, batches-expiry,
 * pharmacy); prices (T14), stock (T17) and the admin UI (T15) are out of scope.
 */

const READ = { module: "catalog", permission: "catalog.read", rateClass: "read" } as const;
const WRITE = { module: "catalog", permission: "catalog.manage", rateClass: "write" } as const;

const routes: AnyRouteDef[] = [
  // --- Categories ----------------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/catalog/categories",
    ...READ,
    summary: "List categories.",
    schema: { response: ListCategoriesResponse },
    handler: async (ctx) => ({ categories: await svc.listCategories(ctx) }),
  }),
  defineRoute({
    method: "GET",
    url: "/catalog/categories/:id",
    ...READ,
    summary: "Get a category.",
    schema: { params: ResourceParams, response: CategoryResponse },
    handler: async (ctx, i) => ({ category: await svc.getCategory(ctx, i.params.id) }),
  }),
  defineRoute({
    method: "POST",
    url: "/catalog/categories",
    ...WRITE,
    summary: "Create a category.",
    schema: { body: CreateCategory, response: CategoryResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { category: await svc.createCategory(ctx, i.body) };
    },
  }),
  defineRoute({
    method: "PATCH",
    url: "/catalog/categories/:id",
    ...WRITE,
    summary: "Update a category.",
    schema: { params: ResourceParams, body: UpdateCategory, response: CategoryResponse },
    handler: async (ctx, i) => ({ category: await svc.updateCategory(ctx, i.params.id, i.body) }),
  }),
  defineRoute({
    method: "DELETE",
    url: "/catalog/categories/:id",
    ...WRITE,
    summary: "Archive a category (master data is archived, never deleted).",
    schema: { params: ResourceParams, response: CategoryResponse },
    handler: async (ctx, i) => ({ category: await svc.archiveCategory(ctx, i.params.id) }),
  }),

  // --- Brands --------------------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/catalog/brands",
    ...READ,
    summary: "List brands.",
    schema: { response: ListBrandsResponse },
    handler: async (ctx) => ({ brands: await svc.listBrands(ctx) }),
  }),
  defineRoute({
    method: "POST",
    url: "/catalog/brands",
    ...WRITE,
    summary: "Create a brand.",
    schema: { body: CreateBrand, response: BrandResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { brand: await svc.createBrand(ctx, i.body) };
    },
  }),
  defineRoute({
    method: "PATCH",
    url: "/catalog/brands/:id",
    ...WRITE,
    summary: "Update a brand.",
    schema: { params: ResourceParams, body: UpdateBrand, response: BrandResponse },
    handler: async (ctx, i) => ({ brand: await svc.updateBrand(ctx, i.params.id, i.body) }),
  }),
  defineRoute({
    method: "DELETE",
    url: "/catalog/brands/:id",
    ...WRITE,
    summary: "Archive a brand.",
    schema: { params: ResourceParams, response: BrandResponse },
    handler: async (ctx, i) => ({ brand: await svc.archiveBrand(ctx, i.params.id) }),
  }),

  // --- Tax classes ---------------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/catalog/tax-classes",
    ...READ,
    summary: "List tax classes.",
    schema: { response: ListTaxClassesResponse },
    handler: async (ctx) => ({ taxClasses: await svc.listTaxClasses(ctx) }),
  }),
  defineRoute({
    method: "POST",
    url: "/catalog/tax-classes",
    ...WRITE,
    summary: "Create a tax class.",
    schema: { body: CreateTaxClass, response: TaxClassResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { taxClass: await svc.createTaxClass(ctx, i.body) };
    },
  }),
  defineRoute({
    method: "PATCH",
    url: "/catalog/tax-classes/:id",
    ...WRITE,
    summary: "Update a tax class.",
    schema: { params: ResourceParams, body: UpdateTaxClass, response: TaxClassResponse },
    handler: async (ctx, i) => ({ taxClass: await svc.updateTaxClass(ctx, i.params.id, i.body) }),
  }),
  defineRoute({
    method: "DELETE",
    url: "/catalog/tax-classes/:id",
    ...WRITE,
    summary: "Archive a tax class.",
    schema: { params: ResourceParams, response: TaxClassResponse },
    handler: async (ctx, i) => ({ taxClass: await svc.archiveTaxClass(ctx, i.params.id) }),
  }),

  // --- Units ---------------------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/catalog/units",
    ...READ,
    summary: "List units.",
    schema: { response: ListUnitsResponse },
    handler: async (ctx) => ({ units: await svc.listUnits(ctx) }),
  }),
  defineRoute({
    method: "POST",
    url: "/catalog/units",
    ...WRITE,
    summary: "Create a unit.",
    schema: { body: CreateUnit, response: UnitResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { unit: await svc.createUnit(ctx, i.body) };
    },
  }),
  defineRoute({
    method: "PATCH",
    url: "/catalog/units/:id",
    ...WRITE,
    summary: "Update a unit.",
    schema: { params: ResourceParams, body: UpdateUnit, response: UnitResponse },
    handler: async (ctx, i) => ({ unit: await svc.updateUnit(ctx, i.params.id, i.body) }),
  }),
  defineRoute({
    method: "DELETE",
    url: "/catalog/units/:id",
    ...WRITE,
    summary: "Archive a unit.",
    schema: { params: ResourceParams, response: UnitResponse },
    handler: async (ctx, i) => ({ unit: await svc.archiveUnit(ctx, i.params.id) }),
  }),

  // --- Unit conversions ----------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/catalog/unit-conversions",
    ...READ,
    summary: "List unit conversions.",
    schema: { response: ListUnitConversionsResponse },
    handler: async (ctx) => ({ conversions: await svc.listUnitConversions(ctx) }),
  }),
  defineRoute({
    method: "POST",
    url: "/catalog/unit-conversions",
    ...WRITE,
    summary: "Create a unit conversion (validated: no cycles, positive integer factor).",
    schema: { body: CreateUnitConversion, response: UnitConversionResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { conversion: await svc.createUnitConversion(ctx, i.body) };
    },
  }),
  defineRoute({
    method: "DELETE",
    url: "/catalog/unit-conversions/:id",
    ...WRITE,
    summary: "Archive a unit conversion.",
    schema: { params: ResourceParams, response: UnitConversionResponse },
    handler: async (ctx, i) => ({ conversion: await svc.archiveUnitConversion(ctx, i.params.id) }),
  }),

  // --- Products ------------------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/catalog/products",
    ...READ,
    summary: "List products (paginated; archived excluded unless requested).",
    schema: { query: ListProductsQuery, response: ListProductsResponse },
    handler: async (ctx, i) =>
      svc.listProducts(ctx, {
        limit: i.query.limit ?? 50,
        offset: i.query.offset ?? 0,
        includeArchived: i.query.includeArchived ?? false,
      }),
  }),
  defineRoute({
    method: "GET",
    url: "/catalog/products/:id",
    ...READ,
    summary: "Get a product with its pharmacy attributes.",
    schema: { params: ResourceParams, response: ProductResponse },
    handler: async (ctx, i) => ({ product: await svc.getProduct(ctx, i.params.id) }),
  }),
  defineRoute({
    method: "POST",
    url: "/catalog/products",
    ...WRITE,
    summary: "Create a product (supports Idempotency-Key; emits an outbox event).",
    schema: { body: CreateProduct, response: ProductResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { product: await svc.createProduct(ctx, i.body) };
    },
  }),
  defineRoute({
    method: "PATCH",
    url: "/catalog/products/:id",
    ...WRITE,
    summary: "Update a product.",
    schema: { params: ResourceParams, body: UpdateProduct, response: ProductResponse },
    handler: async (ctx, i) => ({ product: await svc.updateProduct(ctx, i.params.id, i.body) }),
  }),
  defineRoute({
    method: "DELETE",
    url: "/catalog/products/:id",
    ...WRITE,
    summary: "Archive a product (never deleted).",
    schema: { params: ResourceParams, response: ProductResponse },
    handler: async (ctx, i) => ({ product: await svc.archiveProduct(ctx, i.params.id) }),
  }),

  // --- Variants ------------------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/catalog/variants",
    ...READ,
    summary: "List a product's variants.",
    schema: { query: ListVariantsQuery, response: ListVariantsResponse },
    handler: async (ctx, i) => ({ variants: await svc.listVariants(ctx, i.query.productId) }),
  }),
  defineRoute({
    method: "POST",
    url: "/catalog/variants",
    ...WRITE,
    summary: "Create a variant (requires the variants module).",
    schema: { body: CreateVariant, response: VariantResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { variant: await svc.createVariant(ctx, i.body) };
    },
  }),
  defineRoute({
    method: "PATCH",
    url: "/catalog/variants/:id",
    ...WRITE,
    summary: "Update a variant.",
    schema: { params: ResourceParams, body: UpdateVariant, response: VariantResponse },
    handler: async (ctx, i) => ({ variant: await svc.updateVariant(ctx, i.params.id, i.body) }),
  }),
  defineRoute({
    method: "DELETE",
    url: "/catalog/variants/:id",
    ...WRITE,
    summary: "Archive a variant.",
    schema: { params: ResourceParams, response: VariantResponse },
    handler: async (ctx, i) => ({ variant: await svc.archiveVariant(ctx, i.params.id) }),
  }),

  // --- Barcodes ------------------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/catalog/barcodes",
    ...READ,
    summary: "List a variant's barcodes.",
    schema: { query: ListBarcodesQuery, response: ListBarcodesResponse },
    handler: async (ctx, i) => ({ barcodes: await svc.listBarcodes(ctx, i.query.variantId) }),
  }),
  defineRoute({
    method: "GET",
    url: "/catalog/barcodes/resolve",
    ...READ,
    summary: "Classify a scanned code and resolve it to its variant/product.",
    schema: { query: ResolveBarcodeQuery, response: ResolveBarcodeResponse },
    handler: async (ctx, i) => svc.resolveBarcode(ctx, i.query.code),
  }),
  defineRoute({
    method: "POST",
    url: "/catalog/barcodes",
    ...WRITE,
    summary: "Attach a barcode to a variant (unique per tenant).",
    schema: { body: CreateBarcode, response: BarcodeResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { barcode: await svc.createBarcode(ctx, i.body) };
    },
  }),
  defineRoute({
    method: "POST",
    url: "/catalog/barcodes/generate",
    ...WRITE,
    summary: "Generate an internal EAN-13 (tenant prefix + check digit) for a variant.",
    schema: { body: GenerateBarcodeBody, response: GenerateBarcodeResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { barcode: await svc.generateBarcode(ctx, i.body) };
    },
  }),
  defineRoute({
    method: "DELETE",
    url: "/catalog/barcodes/:id",
    ...WRITE,
    summary: "Remove a barcode.",
    schema: { params: ResourceParams, response: BarcodeResponse.partial() },
    handler: async (ctx, i) => {
      await svc.deleteBarcode(ctx, i.params.id);
      ctx.reply.code(204);
      return {};
    },
  }),

  // --- Custom field definitions -------------------------------------------
  defineRoute({
    method: "GET",
    url: "/catalog/custom-fields",
    ...READ,
    summary: "List custom-field definitions.",
    schema: { response: ListCustomFieldDefsResponse },
    handler: async (ctx) => ({ defs: await svc.listCustomFieldDefs(ctx) }),
  }),
  defineRoute({
    method: "POST",
    url: "/catalog/custom-fields",
    ...WRITE,
    summary: "Define a custom field for products or variants.",
    schema: { body: CreateCustomFieldDef, response: CustomFieldDefResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { def: await svc.createCustomFieldDef(ctx, i.body) };
    },
  }),
  defineRoute({
    method: "PATCH",
    url: "/catalog/custom-fields/:id",
    ...WRITE,
    summary: "Update a custom-field definition.",
    schema: {
      params: ResourceParams,
      body: UpdateCustomFieldDef,
      response: CustomFieldDefResponse,
    },
    handler: async (ctx, i) => ({ def: await svc.updateCustomFieldDef(ctx, i.params.id, i.body) }),
  }),
  defineRoute({
    method: "DELETE",
    url: "/catalog/custom-fields/:id",
    ...WRITE,
    summary: "Archive a custom-field definition.",
    schema: { params: ResourceParams, response: CustomFieldDefResponse },
    handler: async (ctx, i) => ({ def: await svc.archiveCustomFieldDef(ctx, i.params.id) }),
  }),

  // --- Product images ------------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/catalog/product-images",
    ...READ,
    summary: "List a product's images.",
    schema: { query: ListProductImagesQuery, response: ListProductImagesResponse },
    handler: async (ctx, i) => ({ images: await svc.listProductImages(ctx, i.query.productId) }),
  }),
  defineRoute({
    method: "POST",
    url: "/catalog/product-images",
    ...WRITE,
    summary: "Upload a product image (bytes sniffed; SVG/non-image rejected; size capped).",
    schema: { body: UploadImageBody, response: ProductImageResponse },
    handler: async (ctx, i) => {
      ctx.reply.code(201);
      return { image: await svc.uploadProductImage(ctx, ctx.request.server.imageStore, i.body) };
    },
  }),
  defineRoute({
    method: "DELETE",
    url: "/catalog/product-images/:id",
    ...WRITE,
    summary: "Delete a product image.",
    schema: { params: ResourceParams, response: ProductImageResponse.partial() },
    handler: async (ctx, i) => {
      await svc.deleteProductImage(ctx, ctx.request.server.imageStore, i.params.id);
      ctx.reply.code(204);
      return {};
    },
  }),

  // --- Search --------------------------------------------------------------
  defineRoute({
    method: "GET",
    url: "/catalog/search",
    ...READ,
    summary: "Trigram product search over name/SKU (archived excluded), ranked.",
    schema: { query: SearchQuery, response: SearchResponse },
    handler: async (ctx, i) => ({
      results: await svc.searchProducts(ctx, i.query.q, i.query.limit ?? 20),
    }),
  }),
];

export const catalogRoutes: AnyRouteDef[] = routes;
