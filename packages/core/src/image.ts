/**
 * Image type sniffing (T13). A pure, IO-free classifier used by the product-image
 * upload path to decide — from the **bytes themselves**, never the client's
 * claimed content type or file name — whether an upload is a real raster image.
 * SVG (an XML document that can carry script) and any non-image payload are
 * rejected (acceptance). Dimensions are read from each format's header so the
 * API can store them and enforce a maximum.
 *
 * Supported: JPEG, PNG, GIF, WebP. Everything else (incl. SVG, PDF, HTML) → null.
 */

export type ImageFormat = "jpeg" | "png" | "gif" | "webp";

export interface SniffedImage {
  format: ImageFormat;
  /** The canonical content type to store and serve. */
  contentType: string;
  /** Intrinsic pixel dimensions, or null when they cannot be read from the header. */
  width: number | null;
  height: number | null;
}

const CONTENT_TYPE: Record<ImageFormat, string> = {
  jpeg: "image/jpeg",
  png: "image/png",
  gif: "image/gif",
  webp: "image/webp",
};

function u16be(b: Uint8Array, o: number): number {
  return (b[o]! << 8) | b[o + 1]!;
}
function u32le(b: Uint8Array, o: number): number {
  return (b[o]! | (b[o + 1]! << 8) | (b[o + 2]! << 16) | (b[o + 3]! << 24)) >>> 0;
}

function startsWith(b: Uint8Array, sig: number[]): boolean {
  if (b.length < sig.length) return false;
  for (let i = 0; i < sig.length; i++) if (b[i] !== sig[i]) return false;
  return true;
}

/** PNG: dimensions live in the IHDR chunk at bytes 16–23 (big-endian). */
function pngSize(b: Uint8Array): { width: number | null; height: number | null } {
  if (b.length < 24) return { width: null, height: null };
  const width = (u16be(b, 16) << 16) | u16be(b, 18);
  const height = (u16be(b, 20) << 16) | u16be(b, 22);
  return { width, height };
}

/** GIF: logical-screen width/height at bytes 6–9 (little-endian u16). */
function gifSize(b: Uint8Array): { width: number | null; height: number | null } {
  if (b.length < 10) return { width: null, height: null };
  return { width: b[6]! | (b[7]! << 8), height: b[8]! | (b[9]! << 8) };
}

/** JPEG: scan the segment markers for a start-of-frame (SOFn) to read size. */
function jpegSize(b: Uint8Array): { width: number | null; height: number | null } {
  let o = 2; // skip SOI
  while (o + 9 < b.length) {
    if (b[o] !== 0xff) {
      o++;
      continue;
    }
    const marker = b[o + 1]!;
    // SOF0..SOF15 except DHT(c4)/JPG(c8)/DAC(cc) carry frame dimensions.
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: u16be(b, o + 5), width: u16be(b, o + 7) };
    }
    const len = u16be(b, o + 2);
    if (len < 2) break;
    o += 2 + len;
  }
  return { width: null, height: null };
}

/** WebP (VP8/VP8L/VP8X): read size from the chunk after the RIFF/WEBP header. */
function webpSize(b: Uint8Array): { width: number | null; height: number | null } {
  if (b.length < 30) return { width: null, height: null };
  const fourcc = String.fromCharCode(b[12]!, b[13]!, b[14]!, b[15]!);
  if (fourcc === "VP8 ") {
    // Lossy: width/height in the frame header (14-bit, little-endian).
    return { width: (b[26]! | (b[27]! << 8)) & 0x3fff, height: (b[28]! | (b[29]! << 8)) & 0x3fff };
  }
  if (fourcc === "VP8L") {
    const bits = u32le(b, 21);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  if (fourcc === "VP8X") {
    const width = 1 + (b[24]! | (b[25]! << 8) | (b[26]! << 16));
    const height = 1 + (b[27]! | (b[28]! << 8) | (b[29]! << 16));
    return { width, height };
  }
  return { width: null, height: null };
}

/**
 * Classify raw bytes. Returns the detected format, canonical content type and
 * dimensions, or `null` for anything that is not a supported raster image.
 */
export function sniffImage(bytes: Uint8Array): SniffedImage | null {
  // JPEG: FF D8 FF
  if (startsWith(bytes, [0xff, 0xd8, 0xff])) {
    return { format: "jpeg", contentType: CONTENT_TYPE.jpeg, ...jpegSize(bytes) };
  }
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (startsWith(bytes, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
    return { format: "png", contentType: CONTENT_TYPE.png, ...pngSize(bytes) };
  }
  // GIF: "GIF87a" / "GIF89a"
  if (startsWith(bytes, [0x47, 0x49, 0x46, 0x38])) {
    return { format: "gif", contentType: CONTENT_TYPE.gif, ...gifSize(bytes) };
  }
  // WebP: "RIFF"...."WEBP"
  if (
    startsWith(bytes, [0x52, 0x49, 0x46, 0x46]) &&
    bytes.length >= 12 &&
    bytes[8] === 0x57 &&
    bytes[9] === 0x45 &&
    bytes[10] === 0x42 &&
    bytes[11] === 0x50
  ) {
    return { format: "webp", contentType: CONTENT_TYPE.webp, ...webpSize(bytes) };
  }
  return null;
}
