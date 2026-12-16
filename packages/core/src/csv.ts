/**
 * CSV parsing, serialisation and CSV/formula-injection safety (T16).
 *
 * Pure, cross-runtime (Node + the POS/admin webview): no IO, no Node builtins,
 * so the same code validates an upload on the server and previews a file in the
 * browser. The XLSX codec is a server-only concern (it needs zlib) and lives in
 * `apps/api`; everything format-agnostic — the grid of string cells — is shared
 * here.
 *
 * `parseCsv` is a small RFC-4180 reader (quotes, embedded commas/newlines,
 * CRLF). `stringifyCsv` writes RFC-4180 and, when asked, applies
 * {@link escapeFormulaInjection} to every cell so an exported workbook can never
 * execute a formula in Excel/Sheets/LibreOffice (security.md "Import files:
 * formula-injection safe on export").
 */

/** A parsed grid: rows of string cells. Empty trailing lines are dropped. */
export type Cell = string;
export type Row = Cell[];
export type Grid = Row[];

/**
 * Parse CSV text into a grid of string cells (RFC 4180). Fields may be quoted
 * with `"`; a doubled `""` inside a quoted field is a literal quote; quoted
 * fields may span newlines. Both `\n` and `\r\n` end a record. A final trailing
 * newline does not produce an empty row; a blank line in the middle is kept as a
 * one-empty-cell row so row numbers line up with the source.
 */
export function parseCsv(text: string): Grid {
  const rows: Grid = [];
  let row: Row = [];
  let field = "";
  let inQuotes = false;
  let sawAny = false;

  // Strip a UTF-8 BOM if present (Excel writes one).
  const src = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;

  const endField = () => {
    row.push(field);
    field = "";
  };
  const endRow = () => {
    endField();
    rows.push(row);
    row = [];
    sawAny = false;
  };

  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (inQuotes) {
      if (ch === '"') {
        if (src[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"') {
      inQuotes = true;
      sawAny = true;
    } else if (ch === ",") {
      endField();
      sawAny = true;
    } else if (ch === "\n") {
      endRow();
    } else if (ch === "\r") {
      // swallow; the following \n (if any) ends the row
      if (src[i + 1] === "\n") {
        endRow();
        i++;
      } else {
        endRow();
      }
    } else {
      field += ch;
      sawAny = true;
    }
  }
  // Flush the last field/row unless the input ended exactly on a newline.
  if (field.length > 0 || row.length > 0 || sawAny) endRow();
  return rows;
}

/** Characters that make Excel/Sheets treat a cell as a formula. */
const FORMULA_LEADERS = new Set(["=", "+", "-", "@", "\t", "\r"]);

/**
 * Neutralise a spreadsheet formula-injection payload. If `value` begins with a
 * character a spreadsheet would interpret as the start of a formula (`= + - @`,
 * or a leading tab/CR), prefix a single quote so the application shows the text
 * literally and never evaluates it. Idempotent for safe values.
 */
export function escapeFormulaInjection(value: string): string {
  if (value.length > 0 && FORMULA_LEADERS.has(value[0] as string)) {
    return `'${value}`;
  }
  return value;
}

/** Does `value` need to be neutralised before export? (Testable predicate.) */
export function isFormulaInjection(value: string): boolean {
  return value.length > 0 && FORMULA_LEADERS.has(value[0] as string);
}

/** Quote a single field per RFC 4180 if it contains `,`, `"`, `\n` or `\r`. */
function csvField(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export interface StringifyOptions {
  /**
   * Escape formula-injection in every cell (default `true`). Exports always set
   * this; a round-trip test that wants the raw value back can turn it off.
   */
  sanitize?: boolean;
  /** Line terminator. Default `\r\n` (what Excel expects). */
  eol?: string;
}

/**
 * Serialise a grid to CSV text. Every cell is formula-injection-escaped (unless
 * `sanitize: false`) and then RFC-4180 quoted. A trailing EOL is written after
 * the last row.
 */
export function stringifyCsv(rows: Grid, options: StringifyOptions = {}): string {
  const sanitize = options.sanitize ?? true;
  const eol = options.eol ?? "\r\n";
  const out: string[] = [];
  for (const row of rows) {
    const cells = row.map((c) => csvField(sanitize ? escapeFormulaInjection(c) : c));
    out.push(cells.join(","));
  }
  return out.length > 0 ? `${out.join(eol)}${eol}` : "";
}
