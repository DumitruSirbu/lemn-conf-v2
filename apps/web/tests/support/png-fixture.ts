const PNG_SIGNATURE = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const IHDR_TYPE = [0x49, 0x48, 0x44, 0x52];
const IHDR_LENGTH = 13;
const IHDR_LENGTH_OFFSET = 8;
const IHDR_TYPE_OFFSET = 12;
const WIDTH_OFFSET = 16;
const HEIGHT_OFFSET = 20;
const DEFAULT_PNG_BYTES = 64;

/**
 * Bytes that open as a PNG of this size and are padded to `totalBytes`: only the signature and the IHDR header are
 * real, which is all the preset save route reads.
 */
export function pngOf(
  widthPx: number,
  heightPx: number,
  totalBytes = DEFAULT_PNG_BYTES,
): Uint8Array {
  const bytes = new Uint8Array(totalBytes);
  const header = new DataView(bytes.buffer);
  bytes.set(PNG_SIGNATURE, 0);
  header.setUint32(IHDR_LENGTH_OFFSET, IHDR_LENGTH);
  bytes.set(IHDR_TYPE, IHDR_TYPE_OFFSET);
  header.setUint32(WIDTH_OFFSET, widthPx);
  header.setUint32(HEIGHT_OFFSET, heightPx);
  return bytes;
}

export function base64Of(bytes: Uint8Array): string {
  return Buffer.from(bytes).toString("base64");
}
