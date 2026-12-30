/**
 * In-memory product / barcode index (T22, performance-budgets.md).
 *
 * The selling screen must resolve a scanned barcode to its variant and selling
 * unit in well under the 50 ms scan→line budget, and return search results as the
 * cashier types within 30 ms p95 — at 100k SKUs and 300k barcodes, offline. A
 * network round-trip is impossible in the sale path, so the terminal keeps the
 * sellable catalogue in memory: built once from the snapshot at startup and
 * updated incrementally from each pull (sync-protocol §4), never re-fetched.
 *
 * Structures:
 *   - `byBarcode` — a `Map` from the exact scanned string to `{ variant, unit }`,
 *     so a scan is an O(1) lookup.
 *   - a token inverted index — each variant's name/SKU words point back to it, so
 *     a typed query intersects word postings instead of scanning every row; the
 *     last query word is matched as a prefix for type-ahead.
 *
 * It is pure data + logic (no DOM, no IO), fed resolved rows, so it is unit- and
 * perf-tested in isolation and runs identically under Tauri and the PWA.
 */

/** A sellable unit of a variant (piece, box …) with its resolved price snapshot. */
export interface IndexUnit {
  /** Stable unit id, e.g. `piece`, `box`. */
  readonly unitId: string;
  /** Display label for the unit. */
  readonly unitLabel: string;
  /**
   * How many base selling units one of this unit is, in milli (ADR-0008): a box
   * of 12 is `12000`. Used to convert a unit quantity to the stock quantity and
   * to price alternate units.
   */
  readonly factorMilli: bigint;
  /** The resolved selling price for one of this unit, in minor units (snapshot). */
  readonly unitPriceMinor: number;
}

/** How a barcode maps onto a variant: which selling unit it rings up. */
export interface IndexBarcode {
  readonly code: string;
  readonly unitId: string;
}

/** A variant as the terminal needs it to sell: identity, flags, units, barcodes. */
export interface IndexVariant {
  readonly variantId: string;
  readonly productId: string;
  /** Display name (product + variant), used for search and the cart line. */
  readonly name: string;
  /** Optional SKU / short code, also searchable. */
  readonly sku?: string;
  readonly taxClassId: string | null;
  readonly categoryId: string | null;
  /** Product MRP in minor units (PH-2); a batch override may lower it at pick time. */
  readonly mrpMinor: number | null;
  /** Rx-only item: needs a prescription record + permission to dispense (PH-6). */
  readonly rxOnly: boolean;
  /** Serial tracking: none, free-form serial, or IMEI (Luhn-checked). */
  readonly serialType: "none" | "serial" | "imei";
  /** Batch/expiry tracked: a FEFO pick is required at sale (PH-4). */
  readonly batchTracked: boolean;
  /** Decimal quantities allowed (e.g. cable by the metre). */
  readonly sellByDecimal: boolean;
  /** Selling units; the first is the default when a bare name/SKU is chosen. */
  readonly units: readonly IndexUnit[];
  /** Barcodes that ring up this variant (possibly several units). */
  readonly barcodes: readonly IndexBarcode[];
}

/** A resolved match: the variant plus the specific unit that was scanned/chosen. */
export interface IndexMatch {
  readonly variant: IndexVariant;
  readonly unit: IndexUnit;
}

/** Cap on how many variant candidates a single prefix word may contribute. */
const PREFIX_CANDIDATE_CAP = 4000;

/** Split a name/SKU/query into lowercased alphanumeric word tokens. */
export function tokenize(text: string): string[] {
  const out: string[] = [];
  for (const raw of text.toLowerCase().split(/[^a-z0-9]+/)) {
    if (raw !== "") out.push(raw);
  }
  return out;
}

export class ProductIndex {
  private readonly variants = new Map<string, IndexVariant>();
  private readonly unitsById = new Map<string, Map<string, IndexUnit>>();
  private readonly byBarcode = new Map<string, { variantId: string; unitId: string }>();
  /** token → set of variant ids that contain it. */
  private readonly postings = new Map<string, Set<string>>();
  /** Sorted token list for prefix matching; rebuilt lazily when postings change. */
  private sortedTokens: string[] | null = null;

  /** Number of variants held. */
  get size(): number {
    return this.variants.size;
  }

  /** Number of barcodes held. */
  get barcodeCount(): number {
    return this.byBarcode.size;
  }

  /** Build/replace from a full set of rows (snapshot). Clears first. */
  load(variants: Iterable<IndexVariant>): void {
    this.variants.clear();
    this.unitsById.clear();
    this.byBarcode.clear();
    this.postings.clear();
    this.sortedTokens = null;
    this.upsert(variants);
  }

  /** Insert or replace variants (incremental pull). Replaces by `variantId`. */
  upsert(variants: Iterable<IndexVariant>): void {
    for (const variant of variants) {
      const existing = this.variants.get(variant.variantId);
      if (existing) this.detach(existing);
      this.attach(variant);
    }
  }

  /** Remove variants by id (tombstones from a pull). Unknown ids are ignored. */
  remove(variantIds: Iterable<string>): void {
    for (const id of variantIds) {
      const existing = this.variants.get(id);
      if (existing) this.detach(existing);
    }
  }

  private attach(variant: IndexVariant): void {
    this.variants.set(variant.variantId, variant);
    const units = new Map<string, IndexUnit>();
    for (const unit of variant.units) units.set(unit.unitId, unit);
    this.unitsById.set(variant.variantId, units);
    for (const bc of variant.barcodes) {
      this.byBarcode.set(bc.code, { variantId: variant.variantId, unitId: bc.unitId });
    }
    for (const token of this.variantTokens(variant)) {
      let set = this.postings.get(token);
      if (!set) {
        set = new Set();
        this.postings.set(token, set);
        this.sortedTokens = null; // a new token invalidates the prefix list
      }
      set.add(variant.variantId);
    }
  }

  private detach(variant: IndexVariant): void {
    this.variants.delete(variant.variantId);
    this.unitsById.delete(variant.variantId);
    for (const bc of variant.barcodes) {
      const held = this.byBarcode.get(bc.code);
      if (held?.variantId === variant.variantId) this.byBarcode.delete(bc.code);
    }
    for (const token of this.variantTokens(variant)) {
      const set = this.postings.get(token);
      if (!set) continue;
      set.delete(variant.variantId);
      if (set.size === 0) {
        this.postings.delete(token);
        this.sortedTokens = null;
      }
    }
  }

  private variantTokens(variant: IndexVariant): Set<string> {
    const tokens = new Set(tokenize(variant.name));
    if (variant.sku) for (const tk of tokenize(variant.sku)) tokens.add(tk);
    return tokens;
  }

  /** Resolve a scanned/typed barcode to its variant and unit, or `undefined`. */
  lookupBarcode(code: string): IndexMatch | undefined {
    const hit = this.byBarcode.get(code.trim());
    if (!hit) return undefined;
    return this.matchOf(hit.variantId, hit.unitId);
  }

  /** Fetch a variant by id (for recall, batch/serial flows). */
  getVariant(variantId: string): IndexVariant | undefined {
    return this.variants.get(variantId);
  }

  private matchOf(variantId: string, unitId: string): IndexMatch | undefined {
    const variant = this.variants.get(variantId);
    if (!variant) return undefined;
    const unit = this.unitsById.get(variantId)?.get(unitId) ?? variant.units[0];
    if (!unit) return undefined;
    return { variant, unit };
  }

  /**
   * Search variants by name/SKU for the type-ahead list. Complete words must all
   * match (AND); the final word is a prefix, for live typing. Results are the
   * variant with its default (first) unit, ranked: exact barcode/SKU first, then a
   * name that starts with the query, then shorter names. Capped at `limit`.
   */
  search(query: string, limit = 20): IndexMatch[] {
    const trimmed = query.trim();
    if (trimmed === "") return [];

    // A fully numeric query might be a hand-typed barcode: surface it first.
    const direct = this.byBarcode.get(trimmed);

    const tokens = tokenize(trimmed);
    let candidates: Set<string> | null = null;
    if (tokens.length > 0) {
      for (let i = 0; i < tokens.length; i++) {
        const token = tokens[i] as string;
        const isLast = i === tokens.length - 1;
        const set = isLast ? this.prefixCandidates(token) : this.postings.get(token);
        if (!set || set.size === 0) {
          candidates = new Set();
          break;
        }
        candidates = candidates === null ? new Set(set) : intersect(candidates, set);
        if (candidates.size === 0) break;
      }
    }

    const ids = new Set<string>();
    if (direct) ids.add(direct.variantId);
    if (candidates) for (const id of candidates) ids.add(id);

    const lowerQuery = trimmed.toLowerCase();
    const hits: IndexMatch[] = [];
    for (const id of ids) {
      const m = this.matchOf(
        id,
        direct?.variantId === id ? direct.unitId : (this.firstUnitId(id) ?? ""),
      );
      if (m) hits.push(m);
    }
    hits.sort((a, b) => rank(a, b, lowerQuery, direct?.variantId));
    return hits.slice(0, limit);
  }

  private firstUnitId(variantId: string): string | undefined {
    return this.variants.get(variantId)?.units[0]?.unitId;
  }

  /** Variant ids whose token set contains a token starting with `prefix`. */
  private prefixCandidates(prefix: string): Set<string> {
    // Exact token is the common, cheapest case.
    const exact = this.postings.get(prefix);
    const tokens = this.ensureSortedTokens();
    const start = lowerBound(tokens, prefix);
    const result = new Set<string>(exact ?? []);
    for (let i = start; i < tokens.length; i++) {
      const token = tokens[i] as string;
      if (!token.startsWith(prefix)) break;
      if (token === prefix) continue; // already merged
      const set = this.postings.get(token);
      if (!set) continue;
      for (const id of set) {
        result.add(id);
        if (result.size >= PREFIX_CANDIDATE_CAP) return result;
      }
    }
    return result;
  }

  private ensureSortedTokens(): string[] {
    if (this.sortedTokens === null) {
      this.sortedTokens = [...this.postings.keys()].sort();
    }
    return this.sortedTokens;
  }
}

/** Intersection of two string sets, iterating the smaller one. */
function intersect(a: Set<string>, b: Set<string>): Set<string> {
  const [small, large] = a.size <= b.size ? [a, b] : [b, a];
  const out = new Set<string>();
  for (const id of small) if (large.has(id)) out.add(id);
  return out;
}

/** First index in sorted `arr` whose value is ≥ `target` (binary search). */
function lowerBound(arr: readonly string[], target: string): number {
  let lo = 0;
  let hi = arr.length;
  while (lo < hi) {
    const mid = (lo + hi) >>> 1;
    if ((arr[mid] as string) < target) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

/** Ranking comparator: a direct barcode hit first, then name-prefix, then length. */
function rank(
  a: IndexMatch,
  b: IndexMatch,
  lowerQuery: string,
  directId: string | undefined,
): number {
  if (directId) {
    if (a.variant.variantId === directId) return -1;
    if (b.variant.variantId === directId) return 1;
  }
  const aStarts = a.variant.name.toLowerCase().startsWith(lowerQuery) ? 0 : 1;
  const bStarts = b.variant.name.toLowerCase().startsWith(lowerQuery) ? 0 : 1;
  if (aStarts !== bStarts) return aStarts - bStarts;
  if (a.variant.name.length !== b.variant.name.length) {
    return a.variant.name.length - b.variant.name.length;
  }
  return a.variant.name.localeCompare(b.variant.name);
}
