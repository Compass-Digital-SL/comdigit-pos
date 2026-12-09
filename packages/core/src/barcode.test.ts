import fc from "fast-check";
import { describe, expect, it } from "vitest";
import {
  eanCheckDigit,
  generateInternalBarcode,
  isValidRetailBarcode,
  parseBarcode,
} from "./barcode.js";

describe("eanCheckDigit", () => {
  it("matches known GS1 examples", () => {
    // EAN-13 4006381333931 → check digit 1 over payload 400638133393.
    expect(eanCheckDigit("400638133393")).toBe(1);
    // UPC-A 036000291452 → check digit 2 over payload 03600029145.
    expect(eanCheckDigit("03600029145")).toBe(2);
    // EAN-8 73513537 → check digit 7 over payload 7351353.
    expect(eanCheckDigit("7351353")).toBe(7);
  });

  it("rejects non-digits", () => {
    expect(() => eanCheckDigit("12a45")).toThrow();
  });
});

describe("generateInternalBarcode", () => {
  it("builds a 13-digit internal EAN that parses back as internal and valid", () => {
    const code = generateInternalBarcode({ prefix: "200", sequence: 42 });
    expect(code).toHaveLength(13);
    expect(code.startsWith("200")).toBe(true);
    const parsed = parseBarcode(code);
    expect(parsed.symbology).toBe("ean13");
    expect(parsed.internal).toBe(true);
    expect(parsed.checkDigitValid).toBe(true);
  });

  it("rejects a bad prefix or oversized sequence", () => {
    expect(() => generateInternalBarcode({ prefix: "100", sequence: 1 })).toThrow();
    expect(() => generateInternalBarcode({ prefix: "20", sequence: 1 })).toThrow();
    expect(() => generateInternalBarcode({ prefix: "200", sequence: 1_000_000_000 })).toThrow();
    expect(() => generateInternalBarcode({ prefix: "200", sequence: -1 })).toThrow();
  });

  it("property: every generated code is a valid, internal EAN-13 round-trip", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 200, max: 299 }),
        fc.integer({ min: 0, max: 999_999_999 }),
        (prefix, sequence) => {
          const code = generateInternalBarcode({ prefix: String(prefix), sequence });
          const parsed = parseBarcode(code);
          expect(code).toHaveLength(13);
          expect(parsed.symbology).toBe("ean13");
          expect(parsed.internal).toBe(true);
          expect(parsed.checkDigitValid).toBe(true);
          expect(isValidRetailBarcode(code)).toBe(true);
        },
      ),
    );
  });
});

describe("parseBarcode", () => {
  it("classifies the retail symbologies by length", () => {
    expect(parseBarcode("4006381333931").symbology).toBe("ean13");
    expect(parseBarcode("036000291452").symbology).toBe("upca");
    expect(parseBarcode("73513537").symbology).toBe("ean8");
  });

  it("flags a bad check digit without throwing", () => {
    const parsed = parseBarcode("4006381333930"); // last digit wrong
    expect(parsed.symbology).toBe("ean13");
    expect(parsed.checkDigitValid).toBe(false);
  });

  it("treats free-text as Code 128", () => {
    const parsed = parseBarcode("SN-ABC-00123");
    expect(parsed.symbology).toBe("code128");
    expect(parsed.internal).toBe(false);
    expect(parsed.checkDigitValid).toBe(false);
  });

  it("trims whitespace and rejects empty / non-printable input", () => {
    expect(parseBarcode("  4006381333931  ").value).toBe("4006381333931");
    expect(() => parseBarcode("   ")).toThrow();
    expect(() => parseBarcode("ab\u0001cd")).toThrow();
  });

  it("only a leading 2 marks an EAN-13 internal", () => {
    expect(parseBarcode("4006381333931").internal).toBe(false);
    expect(generateInternalBarcode({ prefix: "255", sequence: 7 })[0]).toBe("2");
  });
});
