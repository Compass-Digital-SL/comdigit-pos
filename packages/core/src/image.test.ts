import { describe, expect, it } from "vitest";
import { sniffImage } from "./image.js";

/** Build a minimal byte buffer from a signature plus trailing padding. */
function buf(bytes: number[], pad = 0): Uint8Array {
  return new Uint8Array([...bytes, ...new Array(pad).fill(0)]);
}

/** ASCII string → bytes (core has no node types, so no TextEncoder). */
function ascii(s: string): Uint8Array {
  return new Uint8Array(Array.from(s, (c) => c.charCodeAt(0)));
}

describe("sniffImage", () => {
  it("detects a PNG and reads its dimensions from IHDR", () => {
    const sig = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
    const ihdrLen = [0, 0, 0, 0x0d];
    const ihdr = [0x49, 0x48, 0x44, 0x52];
    const size = [0, 0, 0, 0x10, 0, 0, 0, 0x08]; // 16 x 8
    const png = new Uint8Array([...sig, ...ihdrLen, ...ihdr, ...size]);
    const result = sniffImage(png);
    expect(result).toMatchObject({ format: "png", contentType: "image/png", width: 16, height: 8 });
  });

  it("detects a JPEG via its SOI/APP0 marker", () => {
    const result = sniffImage(buf([0xff, 0xd8, 0xff, 0xe0], 20));
    expect(result?.format).toBe("jpeg");
    expect(result?.contentType).toBe("image/jpeg");
  });

  it("detects a GIF and its logical screen size", () => {
    // "GIF89a" + width 3 (LE) + height 5 (LE)
    const gif = new Uint8Array([0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 3, 0, 5, 0]);
    expect(sniffImage(gif)).toMatchObject({ format: "gif", width: 3, height: 5 });
  });

  it("detects a WebP (VP8X) container", () => {
    const riff = [0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0]; // RIFF + size
    const webp = [0x57, 0x45, 0x42, 0x50]; // WEBP
    const vp8x = [0x56, 0x50, 0x38, 0x58, 0, 0, 0, 0, 0, 0]; // VP8X + flags
    const dims = [0, 0, 0, 0, 0, 0]; // 1x1
    const result = sniffImage(new Uint8Array([...riff, ...webp, ...vp8x, ...dims]));
    expect(result?.format).toBe("webp");
  });

  it("rejects SVG, plain XML, PDF and empty input", () => {
    const svg = ascii('<svg xmlns="http://www.w3.org/2000/svg"></svg>');
    expect(sniffImage(svg)).toBeNull();
    expect(sniffImage(ascii('<?xml version="1.0"?>'))).toBeNull();
    expect(sniffImage(new Uint8Array([0x25, 0x50, 0x44, 0x46]))).toBeNull(); // %PDF
    expect(sniffImage(new Uint8Array([]))).toBeNull();
  });
});
