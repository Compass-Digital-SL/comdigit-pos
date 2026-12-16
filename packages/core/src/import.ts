/**
 * Import framework — the pure, format-agnostic core of the import/export tooling
 * (T16). Parsing a file into a {@link Grid} (CSV here, XLSX server-side) and
 * writing it back to the database (the entity adapters in `apps/api`) are the
 * edges; everything in between — how a source column maps to an entity field,
 * how a raw string cell coerces to a typed value, what counts as a bad row and
 * why — lives here so it is exhaustively unit-testable and behaves identically
 * on the server and in the browser preview.
 *
 * An **entity** (products, categories, …) is described by an {@link EntitySpec}:
 * its ordered {@link ColumnSpec fields} and the natural key that makes a re-run
 * idempotent (upsert, never duplicate). A {@link ColumnMapping} ties the source
 * file's header names to those fields. {@link coerceRow} turns one raw row into
 * either a typed record or a list of {@link RowError}s (row number, column,
 * reason) — the validation report the wizard shows and the committer trusts.
 */

import type { Grid, Row } from "./csv.js";

/** The coercion applied to a raw string cell. */
export type ColumnType = "string" | "integer" | "decimal" | "money" | "boolean" | "enum" | "date";

/** One field of an importable/exportable entity. */
export interface ColumnSpec {
  /** Stable field key used in the mapping and the typed record. */
  key: string;
  /** Human label; also the default header in a generated template. */
  label: string;
  type: ColumnType;
  /** A missing/blank value is an error on import. */
  required?: boolean;
  /** For `type: "enum"`: the permitted values (lower-cased compare). */
  enumValues?: readonly string[];
  /**
   * For `type: "money"` and `"decimal"`: digits after the decimal point. Money
   * is stored as integer minor units, so scale 2 turns `"1234.50"` into `123450`.
   * Quantities use scale 3 (`numeric(14,3)`).
   */
  scale?: number;
  /** Example value shown in the downloadable template's comment row. */
  example?: string;
}

/** A description of an importable/exportable entity. */
export interface EntitySpec {
  /** Stable entity id, e.g. `products`. */
  id: string;
  label: string;
  columns: readonly ColumnSpec[];
  /**
   * The field key(s) that identify a row across runs. A second import of the
   * same natural key updates the existing record instead of inserting a new one
   * (acceptance: "a re-run doesn't duplicate").
   */
  naturalKey: readonly string[];
}

/**
 * Maps the source file to an entity. `columns[fieldKey]` is the source header
 * name to read that field from; a field absent from the map is left unset
 * (defaulted or, if required, reported). Saved and re-used across imports.
 */
export interface ColumnMapping {
  entity: string;
  /** field key → source header (exact, case-insensitive match on the header row). */
  columns: Record<string, string>;
}

/** A typed value produced by coercion. `null` means "blank / not provided". */
export type CellValue = string | number | bigint | boolean | null;

/** A validated row: field key → typed value. */
export type TypedRecord = Record<string, CellValue>;

/** One problem with one cell (or whole row). 1-based row number as in the file. */
export interface RowError {
  row: number;
  /** Source column / field the problem is about; omitted for whole-row problems. */
  column?: string;
  reason: string;
}

/** The resolved position of each mapped field in the source header row. */
export interface ResolvedColumns {
  /** field key → zero-based column index in each data row. */
  index: Record<string, number>;
  /** Fields in the mapping whose header was not found in the file. */
  missingHeaders: string[];
}

/**
 * Resolve the mapping against the file's header row (case-insensitive, trimmed).
 * A mapped field whose header is not present is collected in `missingHeaders` so
 * the caller can reject the whole file before processing a single data row.
 */
export function resolveColumns(
  headerRow: Row,
  mapping: ColumnMapping,
  spec: EntitySpec,
): ResolvedColumns {
  const headerIndex = new Map<string, number>();
  headerRow.forEach((h, i) => {
    const key = h.trim().toLowerCase();
    if (key !== "" && !headerIndex.has(key)) headerIndex.set(key, i);
  });

  const index: Record<string, number> = {};
  const missingHeaders: string[] = [];
  for (const col of spec.columns) {
    const source = mapping.columns[col.key];
    if (source === undefined || source === "") continue;
    const at = headerIndex.get(source.trim().toLowerCase());
    if (at === undefined) {
      missingHeaders.push(source);
    } else {
      index[col.key] = at;
    }
  }
  return { index, missingHeaders };
}

const TRUE_WORDS = new Set(["true", "yes", "y", "1", "t"]);
const FALSE_WORDS = new Set(["false", "no", "n", "0", "f", ""]);

/** Coerce one raw string to the column's type, or return a reason string. */
function coerceCell(raw: string, col: ColumnSpec): { value: CellValue } | { error: string } {
  const text = raw.trim();
  if (text === "") {
    if (col.required) return { error: `${col.label} is required` };
    return { value: null };
  }
  switch (col.type) {
    case "string":
      return { value: text };
    case "integer": {
      if (!/^-?\d+$/.test(text)) return { error: `${col.label} must be a whole number` };
      return { value: Number.parseInt(text, 10) };
    }
    case "decimal":
    case "money": {
      const scale = col.scale ?? (col.type === "money" ? 2 : 3);
      const minor = parseFixedToMinor(text, scale);
      if (minor === null) {
        return { error: `${col.label} must be a number with at most ${scale} decimal places` };
      }
      // Money is stored as bigint minor units; decimals (quantities) too.
      return { value: minor };
    }
    case "boolean": {
      const low = text.toLowerCase();
      if (TRUE_WORDS.has(low)) return { value: true };
      if (FALSE_WORDS.has(low)) return { value: false };
      return { error: `${col.label} must be yes/no` };
    }
    case "enum": {
      const allowed = col.enumValues ?? [];
      const match = allowed.find((v) => v.toLowerCase() === text.toLowerCase());
      if (!match) return { error: `${col.label} must be one of: ${allowed.join(", ")}` };
      return { value: match };
    }
    case "date": {
      // ISO calendar date (YYYY-MM-DD). Kept as a string; the adapter casts.
      if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return { error: `${col.label} must be YYYY-MM-DD` };
      const d = new Date(`${text}T00:00:00Z`);
      if (Number.isNaN(d.getTime())) return { error: `${col.label} is not a valid date` };
      return { value: text };
    }
    default:
      return { error: `${col.label} has an unsupported type` };
  }
}

/**
 * Parse a fixed-point decimal string into integer minor units at `scale`, with
 * no floating-point arithmetic (ADR-0008: money is never a float). Returns the
 * value as a bigint, or `null` if the string is not a clean decimal or has more
 * fractional digits than `scale`. Accepts an optional leading `-` and thousands
 * separators are *not* allowed (ambiguous across locales).
 */
export function parseFixedToMinor(text: string, scale: number): bigint | null {
  const m = /^(-?)(\d+)(?:\.(\d+))?$/.exec(text.trim());
  if (!m) return null;
  const sign = m[1] === "-" ? -1n : 1n;
  const whole = m[2] as string;
  const frac = m[3] ?? "";
  if (frac.length > scale) return null;
  const padded = frac.padEnd(scale, "0");
  const digits = `${whole}${padded}`;
  return sign * BigInt(digits);
}

/** Format integer minor units back to a fixed-point decimal string (for export). */
export function formatMinorToFixed(minor: bigint, scale: number): string {
  const neg = minor < 0n;
  const abs = (neg ? -minor : minor).toString().padStart(scale + 1, "0");
  const whole = abs.slice(0, abs.length - scale) || "0";
  const frac = scale > 0 ? `.${abs.slice(abs.length - scale)}` : "";
  return `${neg ? "-" : ""}${whole}${frac}`;
}

/** The outcome of coercing one data row. */
export type RowOutcome = { ok: true; values: TypedRecord } | { ok: false; errors: RowError[] };

/**
 * Coerce and validate one raw data row against the spec and resolved columns.
 * `rowNumber` is the 1-based line number in the source file (for the report).
 * Every cell problem is collected (not short-circuited) so the user sees all of
 * a row's errors at once.
 */
export function coerceRow(
  cells: Row,
  resolved: ResolvedColumns,
  spec: EntitySpec,
  rowNumber: number,
): RowOutcome {
  const values: TypedRecord = {};
  const errors: RowError[] = [];
  for (const col of spec.columns) {
    const at = resolved.index[col.key];
    const raw = at === undefined ? "" : (cells[at] ?? "");
    const result = coerceCell(raw, col);
    if ("error" in result) {
      errors.push({ row: rowNumber, column: col.label, reason: result.error });
    } else {
      values[col.key] = result.value;
    }
  }
  // Natural-key fields that must be present are those marked `required` (e.g.
  // a product SKU); an *optional* key field (e.g. a blank price level = the base
  // price) is a legitimate part of the key, coalesced to "" by naturalKeyOf. So
  // the required-field checks above already guarantee an identifiable row.
  return errors.length > 0 ? { ok: false, errors } : { ok: true, values };
}

/** The natural-key string for a typed record (for in-file duplicate detection). */
export function naturalKeyOf(values: TypedRecord, spec: EntitySpec): string {
  return spec.naturalKey.map((k) => String(values[k] ?? "")).join("\u0000");
}

/** A good row with its 1-based source line number (for commit-time errors). */
export interface OkRow {
  row: number;
  values: TypedRecord;
}

/** A running tally used while validating or committing an import. */
export interface ImportReport {
  totalRows: number;
  okRows: number;
  errorRows: number;
  /** Capped sample of errors (the full set can be huge). */
  errors: RowError[];
  /** Rows whose natural key duplicated an earlier row in the same file. */
  duplicateRows: number;
}

export const ERROR_SAMPLE_CAP = 1000;

/**
 * Validate a whole grid (header + data rows) against a mapping and spec, without
 * touching any database — the dry run. Returns the report and, when `collect` is
 * true, the typed records for the good rows keyed by natural key (last write
 * wins within the file). A dry run makes no changes (acceptance).
 */
export function validateGrid(
  grid: Grid,
  mapping: ColumnMapping,
  spec: EntitySpec,
  options: { collect?: boolean } = {},
): {
  report: ImportReport;
  resolved: ResolvedColumns;
  records?: Map<string, TypedRecord>;
  /** The deduped good rows in file order (last write wins per natural key). */
  ordered?: OkRow[];
} {
  const report: ImportReport = {
    totalRows: 0,
    okRows: 0,
    errorRows: 0,
    errors: [],
    duplicateRows: 0,
  };
  const header = grid[0] ?? [];
  const resolved = resolveColumns(header, mapping, spec);
  const okByKey = options.collect ? new Map<string, OkRow>() : undefined;
  const seen = new Set<string>();

  for (let r = 1; r < grid.length; r++) {
    const cells = grid[r] as Row;
    // A wholly-empty row is skipped (common trailing artefact), not an error.
    if (cells.every((c) => c.trim() === "")) continue;
    report.totalRows++;
    const rowNumber = r + 1; // 1-based, counting the header as line 1
    const outcome = coerceRow(cells, resolved, spec, rowNumber);
    if (!outcome.ok) {
      report.errorRows++;
      if (report.errors.length < ERROR_SAMPLE_CAP) report.errors.push(...outcome.errors);
      continue;
    }
    const key = naturalKeyOf(outcome.values, spec);
    if (seen.has(key)) report.duplicateRows++;
    seen.add(key);
    report.okRows++;
    if (okByKey) okByKey.set(key, { row: rowNumber, values: outcome.values });
  }
  if (!okByKey) return { report, resolved };
  const ordered = [...okByKey.values()];
  const records = new Map<string, TypedRecord>();
  for (const [key, okRow] of okByKey) records.set(key, okRow.values);
  return { report, resolved, records, ordered };
}

/** The header row a downloadable template carries (the entity's column labels). */
export function templateHeader(spec: EntitySpec): Row {
  return spec.columns.map((c) => c.label);
}

/** A single example data row for a template (the `example` of each column). */
export function templateExampleRow(spec: EntitySpec): Row {
  return spec.columns.map((c) => c.example ?? "");
}
