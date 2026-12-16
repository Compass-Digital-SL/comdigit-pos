import { inflateRawSync } from "node:zlib";
import type { Grid, Row } from "@comdigit/core";

/**
 * A tiny, dependency-free XLSX codec (T16). The import/export framework works on
 * a {@link Grid} of string cells; this module is the only place that knows the
 * OOXML/ZIP container, and it is server-only (it needs `node:zlib`), so the pure
 * cross-runtime logic in `@comdigit/core` stays free of Node builtins.
 *
 * Adding a third-party spreadsheet dependency was avoided deliberately
 * (CLAUDE.md "add dependencies sparingly"; the popular `xlsx` build has a
 * security history). The scope here is small and bounded: a single worksheet of
 * text cells.
 *
 *  - **Write** produces a minimal valid workbook — one sheet, every cell an
 *    inline string — stored uncompressed (ZIP STORE), which Excel, Sheets and
 *    LibreOffice all open. Callers pass already-escaped text (formula-injection
 *    is neutralised upstream), so a leading `=` is shown literally.
 *  - **Read** parses the ZIP central directory, inflates the worksheet (STORE or
 *    DEFLATE), resolves shared strings, and returns the grid. It reads what Excel
 *    and LibreOffice export for a plain table of text/number cells; styled dates
 *    (stored as serial numbers) and formulas are read as their raw stored value.
 */

const textEncoder = new TextEncoder();
const textDecoder = new TextDecoder();

// --- CRC32 (needed by the ZIP format) --------------------------------------

const CRC_TABLE: Int32Array = (() => {
  const table = new Int32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c;
  }
  return table;
})();

function crc32(bytes: Uint8Array): number {
  let crc = -1;
  for (let i = 0; i < bytes.length; i++) {
    crc = (crc >>> 8) ^ (CRC_TABLE[(crc ^ (bytes[i] as number)) & 0xff] as number);
  }
  return (crc ^ -1) >>> 0;
}

// --- XML escaping ----------------------------------------------------------

function xmlEscape(value: string): string {
  return value
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;");
}

function xmlUnescape(value: string): string {
  return value
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#(\d+);/g, (_, d: string) => String.fromCodePoint(Number.parseInt(d, 10)))
    .replace(/&#x([0-9a-fA-F]+);/g, (_, h: string) => String.fromCodePoint(Number.parseInt(h, 16)))
    .replace(/&amp;/g, "&");
}

/** Column index (0-based) → spreadsheet letters (0 → A, 26 → AA). */
function colLetter(index: number): string {
  let n = index;
  let s = "";
  do {
    s = String.fromCharCode(65 + (n % 26)) + s;
    n = Math.floor(n / 26) - 1;
  } while (n >= 0);
  return s;
}

/** Spreadsheet cell ref ("AB12") → 0-based column index. */
function colIndexOf(ref: string): number {
  const letters = /^[A-Z]+/.exec(ref)?.[0] ?? "A";
  let n = 0;
  for (const ch of letters) n = n * 26 + (ch.charCodeAt(0) - 64);
  return n - 1;
}

// --- ZIP writer (STORE) ----------------------------------------------------

interface ZipEntry {
  name: string;
  data: Uint8Array;
  crc: number;
  offset: number;
}

function u16(n: number): number[] {
  return [n & 0xff, (n >>> 8) & 0xff];
}
function u32(n: number): number[] {
  return [n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff];
}

/** Build a ZIP archive from named byte blobs, stored uncompressed. */
function buildZip(files: { name: string; data: Uint8Array }[]): Uint8Array {
  const chunks: number[] = [];
  const entries: ZipEntry[] = [];
  let offset = 0;

  for (const f of files) {
    const nameBytes = textEncoder.encode(f.name);
    const crc = crc32(f.data);
    const header = [
      ...u32(0x04034b50), // local file header signature
      ...u16(20), // version needed
      ...u16(0), // flags
      ...u16(0), // method: 0 = store
      ...u16(0), // mod time
      ...u16(0), // mod date
      ...u32(crc),
      ...u32(f.data.length), // compressed size
      ...u32(f.data.length), // uncompressed size
      ...u16(nameBytes.length),
      ...u16(0), // extra length
    ];
    entries.push({ name: f.name, data: f.data, crc, offset });
    for (const b of header) chunks.push(b);
    for (const b of nameBytes) chunks.push(b);
    for (const b of f.data) chunks.push(b);
    offset += header.length + nameBytes.length + f.data.length;
  }

  const centralStart = offset;
  for (const e of entries) {
    const nameBytes = textEncoder.encode(e.name);
    const central = [
      ...u32(0x02014b50), // central directory header signature
      ...u16(20), // version made by
      ...u16(20), // version needed
      ...u16(0), // flags
      ...u16(0), // method
      ...u16(0), // time
      ...u16(0), // date
      ...u32(e.crc),
      ...u32(e.data.length),
      ...u32(e.data.length),
      ...u16(nameBytes.length),
      ...u16(0), // extra
      ...u16(0), // comment
      ...u16(0), // disk number
      ...u16(0), // internal attrs
      ...u32(0), // external attrs
      ...u32(e.offset),
    ];
    for (const b of central) chunks.push(b);
    for (const b of nameBytes) chunks.push(b);
  }
  const centralSize = chunks.length - centralStart;

  const end = [
    ...u32(0x06054b50), // end of central directory signature
    ...u16(0), // disk
    ...u16(0), // disk with central dir
    ...u16(entries.length),
    ...u16(entries.length),
    ...u32(centralSize),
    ...u32(centralStart),
    ...u16(0), // comment length
  ];
  for (const b of end) chunks.push(b);

  return Uint8Array.from(chunks);
}

// --- ZIP reader ------------------------------------------------------------

function readU32(b: Uint8Array, at: number): number {
  return (
    ((b[at] as number) |
      ((b[at + 1] as number) << 8) |
      ((b[at + 2] as number) << 16) |
      ((b[at + 3] as number) << 24)) >>>
    0
  );
}
function readU16(b: Uint8Array, at: number): number {
  return (b[at] as number) | ((b[at + 1] as number) << 8);
}

/** Extract named entries from a ZIP archive (STORE and DEFLATE methods). */
function readZip(bytes: Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  // Find the end-of-central-directory record (scan backwards for its signature).
  let eocd = -1;
  for (let i = bytes.length - 22; i >= 0; i--) {
    if (readU32(bytes, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("not a zip archive (no end-of-central-directory)");
  const count = readU16(bytes, eocd + 10);
  let p = readU32(bytes, eocd + 16); // central directory offset

  for (let i = 0; i < count; i++) {
    if (readU32(bytes, p) !== 0x02014b50) break;
    const method = readU16(bytes, p + 10);
    const compSize = readU32(bytes, p + 20);
    const nameLen = readU16(bytes, p + 28);
    const extraLen = readU16(bytes, p + 30);
    const commentLen = readU16(bytes, p + 32);
    const localOffset = readU32(bytes, p + 42);
    const name = textDecoder.decode(bytes.subarray(p + 46, p + 46 + nameLen));
    // Local header: data follows name + extra.
    const lNameLen = readU16(bytes, localOffset + 26);
    const lExtraLen = readU16(bytes, localOffset + 28);
    const dataStart = localOffset + 30 + lNameLen + lExtraLen;
    const raw = bytes.subarray(dataStart, dataStart + compSize);
    const data = method === 8 ? new Uint8Array(inflateRawSync(raw)) : raw;
    out.set(name, data);
    p += 46 + nameLen + extraLen + commentLen;
  }
  return out;
}

// --- Public API ------------------------------------------------------------

/** Serialise a grid to a minimal single-sheet XLSX workbook (inline strings). */
export function writeXlsx(grid: Grid): Uint8Array {
  const sheetRows = grid
    .map((row, r) => {
      const cells = row
        .map((value, c) => {
          const ref = `${colLetter(c)}${r + 1}`;
          return `<c r="${ref}" t="inlineStr"><is><t xml:space="preserve">${xmlEscape(value)}</t></is></c>`;
        })
        .join("");
      return `<row r="${r + 1}">${cells}</row>`;
    })
    .join("");

  const sheetXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRows}</sheetData></worksheet>`;

  const workbookXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Sheet1" sheetId="1" r:id="rId1"/></sheets></workbook>`;

  const workbookRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>`;

  const rootRels = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>`;

  const contentTypes = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>`;

  return buildZip([
    { name: "[Content_Types].xml", data: textEncoder.encode(contentTypes) },
    { name: "_rels/.rels", data: textEncoder.encode(rootRels) },
    { name: "xl/workbook.xml", data: textEncoder.encode(workbookXml) },
    { name: "xl/_rels/workbook.xml.rels", data: textEncoder.encode(workbookRels) },
    { name: "xl/worksheets/sheet1.xml", data: textEncoder.encode(sheetXml) },
  ]);
}

/** `<t>…</t>` text content, concatenating runs (shared strings may be rich text). */
function textOf(fragment: string): string {
  const parts = fragment.match(/<t[^>]*>([\s\S]*?)<\/t>/g) ?? [];
  if (parts.length === 0) return "";
  return parts.map((p) => xmlUnescape(p.replace(/^<t[^>]*>/, "").replace(/<\/t>$/, ""))).join("");
}

/** Parse a single-sheet XLSX workbook into a grid of string cells. */
export function readXlsx(bytes: Uint8Array): Grid {
  const files = readZip(bytes);
  // The first worksheet by convention; fall back to any worksheet part.
  const sheetName =
    [...files.keys()].find((n) => n === "xl/worksheets/sheet1.xml") ??
    [...files.keys()].find((n) => /^xl\/worksheets\/.*\.xml$/.test(n));
  if (!sheetName) throw new Error("workbook has no worksheet");
  const sheetXml = textDecoder.decode(files.get(sheetName) as Uint8Array);

  // Shared strings (t="s" cells index into this table).
  const shared: string[] = [];
  const sharedPart = files.get("xl/sharedStrings.xml");
  if (sharedPart) {
    const xml = textDecoder.decode(sharedPart);
    for (const si of xml.match(/<si>[\s\S]*?<\/si>/g) ?? []) shared.push(textOf(si));
  }

  const grid: Grid = [];
  let maxCols = 0;
  for (const rowXml of sheetXml.match(/<row\b[^>]*>[\s\S]*?<\/row>/g) ?? []) {
    const row: Row = [];
    for (const cellXml of rowXml.match(/<c\b[^>]*\/>|<c\b[^>]*>[\s\S]*?<\/c>/g) ?? []) {
      const ref = /r="([A-Z]+\d+)"/.exec(cellXml)?.[1];
      const type = /t="([^"]+)"/.exec(cellXml)?.[1] ?? "n";
      const ci = ref ? colIndexOf(ref) : row.length;
      let value = "";
      if (type === "inlineStr") {
        value = textOf(cellXml);
      } else if (type === "s") {
        const idx = Number.parseInt(/<v>([\s\S]*?)<\/v>/.exec(cellXml)?.[1] ?? "0", 10);
        value = shared[idx] ?? "";
      } else {
        // number, boolean or formula string: take the raw stored value
        value = xmlUnescape(/<v>([\s\S]*?)<\/v>/.exec(cellXml)?.[1] ?? "");
      }
      while (row.length < ci) row.push("");
      row[ci] = value;
    }
    maxCols = Math.max(maxCols, row.length);
    grid.push(row);
  }
  // Pad ragged rows so every row has the same arity as the widest.
  for (const row of grid) while (row.length < maxCols) row.push("");
  return grid;
}
