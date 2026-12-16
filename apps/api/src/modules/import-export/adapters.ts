import {
  type EntitySpec,
  formatMinorToFixed,
  type Grid,
  parseBarcode,
  type RowError,
  type TypedRecord,
} from "@comdigit/core";
import type { TenantTx } from "../../db.js";
import { ENTITY_SPECS } from "./entities.js";

/**
 * Entity adapters (T16): the bridge between a validated grid of typed records
 * and the database. Each adapter upserts by the entity's natural key (a re-run
 * updates, never duplicates — acceptance) and resolves human-stable code/SKU
 * references to ids, reporting an unknown reference as a row-level error.
 *
 * Products and barcodes are committed in **batched multi-row upserts** so the
 * performance target (100k products + 300k barcodes ≤ 10 min) is reachable;
 * reference lookups are built once per job in {@link EntityAdapter.prepare} and
 * reused across every chunk's transaction. The smaller entities (categories,
 * variants, prices) use the same seam.
 *
 * This registry is how T17/T18/T31/T32 plug in: an opening-stock, serial, batch,
 * supplier, customer-credit or loyalty adapter registers here against the same
 * framework and wizard, writing opening balances as **ledger entries**, never as
 * edited balances.
 */

/** A good row with its 1-based source line (for commit-time error reporting). */
export interface RecordRow {
  row: number;
  values: TypedRecord;
}

export interface CommitResult {
  /** Rows written (inserted or updated). */
  ok: number;
  /** Rows rejected at commit time (unknown reference), with row + column + reason. */
  errors: RowError[];
}

/** Lookups an adapter builds once per job and reuses across chunk transactions. */
export type AdapterCtx = Record<string, Map<string, string>>;

export interface EntityAdapter {
  spec: EntitySpec;
  /** Build the code/SKU → id lookups this adapter needs (own transaction). */
  prepare(tx: TenantTx, tenantId: string): Promise<AdapterCtx>;
  /** Upsert one chunk of records (own transaction). */
  commitChunk(
    tx: TenantTx,
    tenantId: string,
    ctx: AdapterCtx,
    chunk: RecordRow[],
  ): Promise<CommitResult>;
  /** Optional whole-entity pass after all chunks (e.g. link category parents). */
  finalize?(tx: TenantTx, tenantId: string, ctx: AdapterCtx, all: RecordRow[]): Promise<RowError[]>;
  /** Read the entity's current rows as a grid (header + data) for export. */
  exportGrid(tx: TenantTx): Promise<Grid>;
}

// --- helpers ---------------------------------------------------------------

type Scalar = string | number | bigint | boolean | null;
const str = (v: unknown): string | null => (v === null || v === undefined ? null : String(v));
const bool = (v: unknown): boolean => v === true;
const int = (v: unknown): number | null => (v === null || v === undefined ? null : Number(v));

/** Load a `code → id` map for a small master-data table. */
async function codeToId(tx: TenantTx, table: string): Promise<Map<string, string>> {
  const rows = (await tx`select code, id from ${tx(table)}`) as unknown as {
    code: string;
    id: string;
  }[];
  return new Map(rows.map((r) => [r.code, r.id]));
}

/** Load a `sku → id` map (products or variants; may be large). */
async function skuToId(tx: TenantTx, table: string): Promise<Map<string, string>> {
  const rows = (await tx`select sku, id from ${tx(table)}`) as unknown as {
    sku: string;
    id: string;
  }[];
  return new Map(rows.map((r) => [r.sku, r.id]));
}

const err = (row: number, column: string, reason: string): RowError => ({ row, column, reason });

// --- categories ------------------------------------------------------------

const categoriesAdapter: EntityAdapter = {
  spec: ENTITY_SPECS.categories as EntitySpec,
  async prepare() {
    return {};
  },
  async commitChunk(tx, tenantId, _ctx, chunk) {
    const rows = chunk.map((r) => ({
      tenant_id: tenantId,
      code: str(r.values.code),
      name: str(r.values.name),
      is_medicine: bool(r.values.isMedicine),
      sort_order: int(r.values.sortOrder) ?? 0,
    }));
    if (rows.length > 0) {
      await tx`
        insert into categories ${tx(rows, "tenant_id", "code", "name", "is_medicine", "sort_order")}
        on conflict (tenant_id, code) do update set
          name = excluded.name,
          is_medicine = excluded.is_medicine,
          sort_order = excluded.sort_order,
          updated_at = now()
      `;
    }
    return { ok: rows.length, errors: [] };
  },
  // Parents are linked after every category row exists, so forward references
  // (a child listed before its parent) resolve. An unknown parent is an error.
  async finalize(tx, _tenantId, _ctx, all) {
    const errors: RowError[] = [];
    const map = await codeToId(tx, "categories");
    for (const r of all) {
      const parentCode = str(r.values.parentCode);
      if (!parentCode) continue;
      const parentId = map.get(parentCode);
      const selfCode = str(r.values.code);
      if (!parentId) {
        errors.push(err(r.row, "Parent code", `unknown parent category "${parentCode}"`));
        continue;
      }
      if (parentCode === selfCode) {
        errors.push(err(r.row, "Parent code", "a category cannot be its own parent"));
        continue;
      }
      await tx`update categories set parent_id = ${parentId}, updated_at = now()
               where code = ${selfCode}`;
    }
    return errors;
  },
  async exportGrid(tx) {
    const rows = (await tx`
      select c.code, c.name, p.code as parent_code, c.is_medicine, c.sort_order
      from categories c left join categories p on p.id = c.parent_id
      where c.archived_at is null order by c.sort_order, c.code
    `) as unknown as {
      code: string;
      name: string;
      parent_code: string | null;
      is_medicine: boolean;
      sort_order: number;
    }[];
    const grid: Grid = [["Code", "Name", "Parent code", "Is medicine", "Sort order"]];
    for (const r of rows) {
      grid.push([
        r.code,
        r.name,
        r.parent_code ?? "",
        r.is_medicine ? "yes" : "no",
        String(r.sort_order),
      ]);
    }
    return grid;
  },
};

// --- products --------------------------------------------------------------

const productsAdapter: EntityAdapter = {
  spec: ENTITY_SPECS.products as EntitySpec,
  async prepare(tx) {
    return {
      categories: await codeToId(tx, "categories"),
      brands: await codeToId(tx, "brands"),
      taxClasses: await codeToId(tx, "tax_classes"),
      units: await codeToId(tx, "units"),
    };
  },
  async commitChunk(tx, tenantId, ctx, chunk) {
    const errors: RowError[] = [];
    const rows: Record<string, Scalar>[] = [];
    for (const r of chunk) {
      const v = r.values;
      const resolve = (code: string | null, map: Map<string, string>, column: string) => {
        if (!code) return null;
        const id = map.get(code);
        if (!id) errors.push(err(r.row, column, `unknown ${column.toLowerCase()} "${code}"`));
        return id ?? null;
      };
      const categoryId = resolve(
        str(v.categoryCode),
        ctx.categories as Map<string, string>,
        "Category code",
      );
      const brandId = resolve(str(v.brandCode), ctx.brands as Map<string, string>, "Brand code");
      const taxClassId = resolve(
        str(v.taxClassCode),
        ctx.taxClasses as Map<string, string>,
        "Tax class code",
      );
      const baseUnitId = resolve(
        str(v.baseUnitCode),
        ctx.units as Map<string, string>,
        "Base unit code",
      );
      // A row with an unknown reference is skipped (reported), not written.
      const hadRefError = errors.some((e) => e.row === r.row);
      if (hadRefError) continue;
      rows.push({
        tenant_id: tenantId,
        sku: str(v.sku),
        name: str(v.name),
        description: str(v.description),
        category_id: categoryId,
        brand_id: brandId,
        tax_class_id: taxClassId,
        base_unit_id: baseUnitId,
        track_serial: bool(v.trackSerial),
        track_batch: bool(v.trackBatch),
        sell_by_decimal: bool(v.sellByDecimal),
        rx_only: bool(v.rxOnly),
        warranty_months: int(v.warrantyMonths),
        warranty_type: str(v.warrantyType) ?? "none",
      });
    }
    if (rows.length === 0) return { ok: 0, errors };

    const returned = (await tx`
      insert into products ${tx(
        rows,
        "tenant_id",
        "sku",
        "name",
        "description",
        "category_id",
        "brand_id",
        "tax_class_id",
        "base_unit_id",
        "track_serial",
        "track_batch",
        "sell_by_decimal",
        "rx_only",
        "warranty_months",
        "warranty_type",
      )}
      on conflict (tenant_id, sku) do update set
        name = excluded.name,
        description = excluded.description,
        category_id = excluded.category_id,
        brand_id = excluded.brand_id,
        tax_class_id = excluded.tax_class_id,
        base_unit_id = excluded.base_unit_id,
        track_serial = excluded.track_serial,
        track_batch = excluded.track_batch,
        sell_by_decimal = excluded.sell_by_decimal,
        rx_only = excluded.rx_only,
        warranty_months = excluded.warranty_months,
        warranty_type = excluded.warranty_type,
        updated_at = now()
      returning id, sku
    `) as unknown as { id: string; sku: string }[];

    // Every product has a default variant (T13). Create it if absent so the
    // product is sellable and prices/barcodes can reference it by the SKU.
    const variantRows = returned.map((p) => ({
      tenant_id: tenantId,
      product_id: p.id,
      sku: p.sku,
      is_default: true,
    }));
    if (variantRows.length > 0) {
      await tx`
        insert into variants ${tx(variantRows, "tenant_id", "product_id", "sku", "is_default")}
        on conflict (tenant_id, sku) do nothing
      `;
    }
    return { ok: rows.length, errors };
  },
  async exportGrid(tx) {
    const rows = (await tx`
      select pr.sku, pr.name, pr.description,
             c.code as category_code, b.code as brand_code,
             t.code as tax_class_code, u.code as base_unit_code,
             pr.track_serial, pr.track_batch, pr.sell_by_decimal, pr.rx_only,
             pr.warranty_months, pr.warranty_type
      from products pr
      left join categories c on c.id = pr.category_id
      left join brands b on b.id = pr.brand_id
      left join tax_classes t on t.id = pr.tax_class_id
      left join units u on u.id = pr.base_unit_id
      where pr.archived_at is null order by pr.sku
    `) as unknown as Record<string, unknown>[];
    const header = (ENTITY_SPECS.products as EntitySpec).columns.map((c) => c.label);
    const grid: Grid = [header];
    const yn = (v: unknown) => (v === true ? "yes" : "no");
    for (const r of rows) {
      grid.push([
        String(r.sku ?? ""),
        String(r.name ?? ""),
        String(r.description ?? ""),
        String(r.category_code ?? ""),
        String(r.brand_code ?? ""),
        String(r.tax_class_code ?? ""),
        String(r.base_unit_code ?? ""),
        yn(r.track_serial),
        yn(r.track_batch),
        yn(r.sell_by_decimal),
        yn(r.rx_only),
        r.warranty_months === null || r.warranty_months === undefined
          ? ""
          : String(r.warranty_months),
        String(r.warranty_type ?? "none"),
      ]);
    }
    return grid;
  },
};

// --- variants --------------------------------------------------------------

const variantsAdapter: EntityAdapter = {
  spec: ENTITY_SPECS.variants as EntitySpec,
  async prepare(tx) {
    return { products: await skuToId(tx, "products") };
  },
  async commitChunk(tx, tenantId, ctx, chunk) {
    const errors: RowError[] = [];
    const rows: Record<string, Scalar>[] = [];
    for (const r of chunk) {
      const productSku = str(r.values.productSku);
      const productId = productSku
        ? (ctx.products as Map<string, string>).get(productSku)
        : undefined;
      if (!productId) {
        errors.push(err(r.row, "Product SKU", `unknown product "${productSku ?? ""}"`));
        continue;
      }
      rows.push({
        tenant_id: tenantId,
        product_id: productId,
        sku: str(r.values.sku),
        name: str(r.values.name),
      });
    }
    if (rows.length > 0) {
      await tx`
        insert into variants ${tx(rows, "tenant_id", "product_id", "sku", "name")}
        on conflict (tenant_id, sku) do update set
          name = excluded.name, updated_at = now()
      `;
    }
    return { ok: rows.length, errors };
  },
  async exportGrid(tx) {
    const rows = (await tx`
      select v.sku, p.sku as product_sku, v.name
      from variants v join products p on p.id = v.product_id
      where v.archived_at is null order by p.sku, v.sku
    `) as unknown as { sku: string; product_sku: string; name: string | null }[];
    const grid: Grid = [["Variant SKU", "Product SKU", "Name"]];
    for (const r of rows) grid.push([r.sku, r.product_sku, r.name ?? ""]);
    return grid;
  },
};

// --- barcodes --------------------------------------------------------------

const barcodesAdapter: EntityAdapter = {
  spec: ENTITY_SPECS.barcodes as EntitySpec,
  async prepare(tx) {
    return { variants: await skuToId(tx, "variants"), units: await codeToId(tx, "units") };
  },
  async commitChunk(tx, tenantId, ctx, chunk) {
    const errors: RowError[] = [];
    const rows: Record<string, Scalar>[] = [];
    for (const r of chunk) {
      const variantSku = str(r.values.variantSku);
      const variantId = variantSku
        ? (ctx.variants as Map<string, string>).get(variantSku)
        : undefined;
      if (!variantId) {
        errors.push(err(r.row, "Variant SKU", `unknown variant "${variantSku ?? ""}"`));
        continue;
      }
      const unitCode = str(r.values.unitCode);
      let unitId: string | null = null;
      if (unitCode) {
        unitId = (ctx.units as Map<string, string>).get(unitCode) ?? null;
        if (!unitId) {
          errors.push(err(r.row, "Unit code", `unknown unit "${unitCode}"`));
          continue;
        }
      }
      const code = str(r.values.code) as string;
      rows.push({
        tenant_id: tenantId,
        variant_id: variantId,
        unit_id: unitId,
        code,
        symbology: parseBarcode(code).symbology,
        is_primary: bool(r.values.isPrimary),
      });
    }
    if (rows.length > 0) {
      await tx`
        insert into barcodes ${tx(rows, "tenant_id", "variant_id", "unit_id", "code", "symbology", "is_primary")}
        on conflict (tenant_id, code) do update set
          variant_id = excluded.variant_id,
          unit_id = excluded.unit_id,
          symbology = excluded.symbology,
          is_primary = excluded.is_primary,
          updated_at = now()
      `;
    }
    return { ok: rows.length, errors };
  },
  async exportGrid(tx) {
    const rows = (await tx`
      select b.code, v.sku as variant_sku, u.code as unit_code, b.is_primary
      from barcodes b
      join variants v on v.id = b.variant_id
      left join units u on u.id = b.unit_id
      order by v.sku, b.code
    `) as unknown as {
      code: string;
      variant_sku: string;
      unit_code: string | null;
      is_primary: boolean;
    }[];
    const grid: Grid = [["Barcode", "Variant SKU", "Unit code", "Primary"]];
    for (const r of rows) {
      grid.push([r.code, r.variant_sku, r.unit_code ?? "", r.is_primary ? "yes" : "no"]);
    }
    return grid;
  },
};

// --- prices ----------------------------------------------------------------

const pricesAdapter: EntityAdapter = {
  spec: ENTITY_SPECS.prices as EntitySpec,
  async prepare(tx) {
    return { variants: await skuToId(tx, "variants"), levels: await codeToId(tx, "price_levels") };
  },
  async commitChunk(tx, tenantId, ctx, chunk) {
    const errors: RowError[] = [];
    let ok = 0;
    for (const r of chunk) {
      const variantSku = str(r.values.variantSku);
      const variantId = variantSku
        ? (ctx.variants as Map<string, string>).get(variantSku)
        : undefined;
      if (!variantId) {
        errors.push(err(r.row, "Variant SKU", `unknown variant "${variantSku ?? ""}"`));
        continue;
      }
      const levelCode = str(r.values.priceLevelCode);
      let levelId: string | null = null;
      if (levelCode) {
        levelId = (ctx.levels as Map<string, string>).get(levelCode) ?? null;
        if (!levelId) {
          errors.push(err(r.row, "Price level code", `unknown price level "${levelCode}"`));
          continue;
        }
      }
      const unitPrice = r.values.unitPrice as bigint;
      // Idempotent upsert of the current base price for this variant+level
      // (no location / unit / customer-level scope). Update if one exists, else
      // insert — a price is master data here, not a ledger movement.
      const existing = (await tx`
        select id from prices
        where variant_id = ${variantId}
          and price_level_id is not distinct from ${levelId}
          and location_id is null and unit_id is null and customer_level_id is null
          and archived_at is null
        limit 1
      `) as unknown as { id: string }[];
      // bigint → text; Postgres casts text → bigint exactly (no float, ADR-0008).
      const price = unitPrice.toString();
      if (existing[0]) {
        await tx`update prices set unit_price = ${price}, updated_at = now()
                 where id = ${existing[0].id}`;
      } else {
        await tx`
          insert into prices (tenant_id, variant_id, price_level_id, unit_price)
          values (${tenantId}, ${variantId}, ${levelId}, ${price})
        `;
      }
      ok++;
    }
    return { ok, errors };
  },
  async exportGrid(tx) {
    const rows = (await tx`
      select v.sku as variant_sku, l.code as price_level_code, pr.unit_price
      from prices pr
      join variants v on v.id = pr.variant_id
      left join price_levels l on l.id = pr.price_level_id
      where pr.archived_at is null and pr.location_id is null
        and pr.unit_id is null and pr.customer_level_id is null
      order by v.sku, l.code nulls first
    `) as unknown as { variant_sku: string; price_level_code: string | null; unit_price: string }[];
    const grid: Grid = [["Variant SKU", "Price level code", "Unit price"]];
    for (const r of rows) {
      grid.push([
        r.variant_sku,
        r.price_level_code ?? "",
        formatMinorToFixed(BigInt(r.unit_price), 2),
      ]);
    }
    return grid;
  },
};

/** The adapter registry, keyed by entity id. */
export const ADAPTERS: Record<string, EntityAdapter> = {
  categories: categoriesAdapter,
  products: productsAdapter,
  variants: variantsAdapter,
  barcodes: barcodesAdapter,
  prices: pricesAdapter,
};

export function entityAdapter(id: string): EntityAdapter | undefined {
  return ADAPTERS[id];
}
