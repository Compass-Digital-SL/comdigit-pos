import type { ImportFormat } from "@comdigit/contracts";
import { type Grid, parseCsv, stringifyCsv } from "@comdigit/core";
import { readXlsx, writeXlsx } from "./xlsx.js";

/**
 * Format dispatch (T16): bytes ↔ {@link Grid}. CSV is handled by the pure core
 * reader/writer; XLSX by the server-only codec. Decoding a file to a grid and
 * encoding a grid for download are the only two things that depend on the file
 * format — everything else works on the grid of string cells.
 */

export function decodeToGrid(bytes: Uint8Array, format: ImportFormat): Grid {
  if (format === "xlsx") return readXlsx(bytes);
  return parseCsv(new TextDecoder().decode(bytes));
}

/** Encode a grid for download. CSV is always formula-injection-escaped. */
export function encodeFromGrid(grid: Grid, format: ImportFormat): Uint8Array {
  if (format === "xlsx") return writeXlsx(grid);
  return new TextEncoder().encode(stringifyCsv(grid, { sanitize: true }));
}

export function contentTypeFor(format: ImportFormat): string {
  return format === "xlsx"
    ? "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"
    : "text/csv";
}

export function extensionFor(format: ImportFormat): string {
  return format === "xlsx" ? "xlsx" : "csv";
}
