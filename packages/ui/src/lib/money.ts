/**
 * Pure helpers for the money and quantity inputs. No floats are used to move
 * between the display string and the stored value: money is an integer number
 * of minor units (CLAUDE.md §3), and quantities are fixed-point decimal strings
 * matching the database's `numeric(14,3)`.
 */

/** Format an integer count of minor units as a major-unit string, e.g. 1250 → "12.50". */
export function formatMinorUnits(minor: number, digits = 2): string {
  if (!Number.isInteger(minor)) throw new RangeError("minor units must be an integer");
  const sign = minor < 0 ? "-" : "";
  const abs = Math.abs(minor)
    .toString()
    .padStart(digits + 1, "0");
  if (digits === 0) return sign + abs;
  const whole = abs.slice(0, abs.length - digits);
  const frac = abs.slice(abs.length - digits);
  return `${sign}${whole}.${frac}`;
}

/**
 * Parse a user-typed major-unit string into an integer count of minor units,
 * without floating-point arithmetic. Returns `null` for anything that is not a
 * well-formed decimal with at most `digits` fractional places. Accepts an
 * optional leading sign, grouping spaces/commas, and a trailing or leading dot.
 */
export function parseToMinorUnits(text: string, digits = 2): number | null {
  const trimmed = text.trim().replace(/[\s,]/g, "");
  if (trimmed === "" || trimmed === "-" || trimmed === "+") return null;
  const match = /^([+-]?)(\d*)(?:\.(\d*))?$/.exec(trimmed);
  if (!match) return null;
  const [, sign, wholeRaw = "", fracRaw = ""] = match;
  if (wholeRaw === "" && fracRaw === "") return null;
  if (fracRaw.length > digits) return null;
  const frac = fracRaw.padEnd(digits, "0");
  const whole = wholeRaw === "" ? "0" : wholeRaw;
  const magnitude = Number(`${whole}${frac}`);
  if (!Number.isSafeInteger(magnitude)) return null;
  return sign === "-" ? -magnitude : magnitude;
}

/**
 * Normalise a user-typed quantity to a canonical fixed-point string with at most
 * `scale` decimals (default 3, to match `numeric(14,3)`). Returns `null` for a
 * malformed or out-of-scale value. The result has no superfluous trailing
 * zeros, e.g. "2.500" → "2.5", "2.000" → "2".
 */
export function normalizeQuantity(text: string, scale = 3): string | null {
  const trimmed = text.trim().replace(/[\s,]/g, "");
  if (trimmed === "") return null;
  const match = /^(\d*)(?:\.(\d*))?$/.exec(trimmed);
  if (!match) return null;
  const [, wholeRaw = "", fracRaw = ""] = match;
  if (wholeRaw === "" && fracRaw === "") return null;
  if (fracRaw.length > scale) return null;
  const whole = wholeRaw === "" ? "0" : wholeRaw.replace(/^0+(?=\d)/, "");
  const frac = fracRaw.replace(/0+$/, "");
  return frac === "" ? whole : `${whole}.${frac}`;
}
