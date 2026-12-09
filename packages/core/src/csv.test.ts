import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { escapeFormulaInjection, isFormulaInjection, parseCsv, stringifyCsv } from "./csv.js";

describe("parseCsv", () => {
  it("parses simple rows", () => {
    expect(parseCsv("a,b,c\n1,2,3\n")).toEqual([
      ["a", "b", "c"],
      ["1", "2", "3"],
    ]);
  });

  it("handles quoted fields with commas, quotes and newlines", () => {
    const text = 'name,note\n"Smith, John","He said ""hi"""\n"multi\nline",x\n';
    expect(parseCsv(text)).toEqual([
      ["name", "note"],
      ["Smith, John", 'He said "hi"'],
      ["multi\nline", "x"],
    ]);
  });

  it("accepts CRLF and strips a BOM", () => {
    expect(parseCsv("﻿a,b\r\n1,2\r\n")).toEqual([
      ["a", "b"],
      ["1", "2"],
    ]);
  });

  it("keeps a blank middle line as a one-empty-cell row", () => {
    expect(parseCsv("a\n\nb\n")).toEqual([["a"], [""], ["b"]]);
  });

  it("does not emit a trailing empty row for a final newline", () => {
    expect(parseCsv("a,b\n")).toEqual([["a", "b"]]);
  });
});

describe("escapeFormulaInjection", () => {
  it.each(["=1+1", "+1", "-1", "@SUM(A1)", "\tx", "\rx"])("neutralises %j", (payload) => {
    expect(isFormulaInjection(payload)).toBe(true);
    expect(escapeFormulaInjection(payload)).toBe(`'${payload}`);
  });

  it("leaves safe values untouched", () => {
    for (const safe of ["abc", "1.50", "Smith, John", "a=b", ""]) {
      expect(isFormulaInjection(safe)).toBe(false);
      expect(escapeFormulaInjection(safe)).toBe(safe);
    }
  });

  it("is idempotent", () => {
    const once = escapeFormulaInjection("=cmd");
    expect(escapeFormulaInjection(once)).toBe(once);
  });
});

describe("stringifyCsv", () => {
  it("escapes formula-injection on every exported cell by default", () => {
    const out = stringifyCsv([["=A1", "ok", "-2"]]);
    expect(out).toBe("'=A1,ok,'-2\r\n");
  });

  it("quotes fields that need it", () => {
    expect(stringifyCsv([["a,b", 'x"y', "l\nn"]], { sanitize: false })).toBe(
      '"a,b","x""y","l\nn"\r\n',
    );
  });

  it("round-trips arbitrary grids with sanitize off (only a leading BOM is special)", () => {
    fc.assert(
      fc.property(
        fc
          .array(
            fc.array(
              fc.string().filter((s) => !s.includes("﻿")),
              { minLength: 1, maxLength: 5 },
            ),
            { minLength: 1, maxLength: 20 },
          )
          .filter((rows) => rows.every((r) => r.length === rows[0]?.length)),
        (rows) => {
          const text = stringifyCsv(rows, { sanitize: false });
          expect(parseCsv(text)).toEqual(rows);
        },
      ),
    );
  });
});
