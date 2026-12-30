/**
 * Synthetic catalogue fixture for the scan-replay performance benchmark (T22,
 * performance-budgets.md). Builds a deterministic set of variants and barcodes at
 * the realistic data-set scale (100k SKUs / 300k barcodes) so the scan→line and
 * search budgets are measured against the same shape every run. Deterministic
 * (seeded PRNG) so the benchmark is reproducible and a regression is real, not
 * noise.
 */

import { generateInternalBarcode } from "@comdigit/core";
import type { IndexVariant } from "./product-index.js";

/** Small deterministic PRNG (mulberry32). */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const BRANDS = [
  "Panadol",
  "Piriton",
  "Amoxil",
  "Zinc",
  "Vitamin",
  "Coca-Cola",
  "Nestle",
  "Maliban",
  "Munchee",
  "Elephant",
  "Keells",
  "Prima",
  "Lux",
  "Signal",
  "Sunlight",
  "Astra",
  "Highland",
  "Anchor",
  "Raigam",
  "Motha",
  "Harischandra",
  "Samaposha",
  "Kotmale",
  "Ritzbury",
];
const FORMS = [
  "500mg",
  "250mg",
  "Tablet",
  "Syrup",
  "400ml",
  "1L",
  "100g",
  "250g",
  "Pack",
  "Bottle",
  "Box",
  "Sachet",
];

/** The result of building a catalogue: the variants plus a sample of barcodes to replay. */
export interface Catalogue {
  readonly variants: IndexVariant[];
  /** A representative sample of valid barcodes, for the scan replay. */
  readonly scanSample: string[];
  /** A representative sample of search prefixes, for the search replay. */
  readonly searchSample: string[];
}

export interface CatalogueOptions {
  readonly variantCount: number;
  /** Barcodes per variant (3 → 300k barcodes for 100k variants). */
  readonly barcodesPerVariant?: number;
  readonly seed?: number;
  /** How many barcodes / prefixes to sample for the replay. */
  readonly sampleSize?: number;
}

/** Build a synthetic catalogue at the given scale. */
export function makeCatalogue(opts: CatalogueOptions): Catalogue {
  const barcodesPerVariant = opts.barcodesPerVariant ?? 3;
  const sampleSize = opts.sampleSize ?? 1000;
  const rand = mulberry32(opts.seed ?? 12345);

  const variants: IndexVariant[] = new Array(opts.variantCount);
  const scanSample: string[] = [];
  const searchSample: string[] = [];
  let sequence = 1;

  for (let i = 0; i < opts.variantCount; i++) {
    const brand = BRANDS[Math.floor(rand() * BRANDS.length)] as string;
    const form = FORMS[Math.floor(rand() * FORMS.length)] as string;
    const name = `${brand} ${form} ${i}`;
    const barcodes = [];
    for (let b = 0; b < barcodesPerVariant; b++) {
      const code = generateInternalBarcode({ prefix: "200", sequence: sequence++ });
      barcodes.push({ code, unitId: "piece" });
      if (
        scanSample.length < sampleSize &&
        i % Math.ceil(opts.variantCount / sampleSize) === 0 &&
        b === 0
      ) {
        scanSample.push(code);
      }
    }
    variants[i] = {
      variantId: `v${i}`,
      productId: `p${i}`,
      name,
      sku: `SKU${i}`,
      taxClassId: "standard",
      categoryId: `c${i % 200}`,
      mrpMinor: null,
      rxOnly: false,
      serialType: "none",
      batchTracked: false,
      sellByDecimal: false,
      units: [
        {
          unitId: "piece",
          unitLabel: "pc",
          factorMilli: 1000n,
          unitPriceMinor: 10000 + (i % 500) * 100,
        },
      ],
      barcodes,
    };
    if (searchSample.length < sampleSize && i % Math.ceil(opts.variantCount / sampleSize) === 0) {
      // A realistic type-ahead: brand + first letters of the form.
      searchSample.push(`${brand.toLowerCase()} ${form.slice(0, 2).toLowerCase()}`);
    }
  }

  return { variants, scanSample, searchSample };
}

/** The p95 of a list of numbers. */
export function p95(values: readonly number[]): number {
  if (values.length === 0) return 0;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return sorted[idx] as number;
}
