// A test-only reader of a TrueType font's character map: which UTF-16 code units the font draws a glyph for. It reads the
// Basic Multilingual Plane subtable (platform 3, encoding 1, format 4), which is the one the PDF writer's library reads, so
// a letter missing here is a hole in the PDF whatever other subtables hold. No dependency: the format is a short table.
const CMAP_TAG = "cmap";
const WINDOWS_PLATFORM = 3;
const UNICODE_BMP_ENCODING = 1;
const FORMAT_4 = 4;
const MISSING_GLYPH = 0;
const LAST_CODE_UNIT = 0xffff;

function tableOffset(view: DataView, wanted: string): number {
  const tableCount = view.getUint16(4);
  for (let index = 0; index < tableCount; index += 1) {
    const record = 12 + index * 16;
    const tag = String.fromCharCode(
      ...[0, 1, 2, 3].map((byte) => view.getUint8(record + byte)),
    );
    if (tag === wanted) return view.getUint32(record + 8);
  }
  throw new Error(`the font has no ${wanted} table`);
}

function bmpSubtableOffset(view: DataView): number {
  const cmap = tableOffset(view, CMAP_TAG);
  const subtableCount = view.getUint16(cmap + 2);
  for (let index = 0; index < subtableCount; index += 1) {
    const record = cmap + 4 + index * 8;
    const matches =
      view.getUint16(record) === WINDOWS_PLATFORM &&
      view.getUint16(record + 2) === UNICODE_BMP_ENCODING;
    if (matches) return cmap + view.getUint32(record + 4);
  }
  throw new Error("the font has no Windows Unicode BMP character map");
}

/** The code units the font has a glyph for. */
export function readBmpCoverage(font: Uint8Array): ReadonlySet<number> {
  const view = new DataView(font.buffer, font.byteOffset, font.byteLength);
  const subtable = bmpSubtableOffset(view);
  if (view.getUint16(subtable) !== FORMAT_4)
    throw new Error("the font's BMP character map is not format 4");

  const segmentCount = view.getUint16(subtable + 6) / 2;
  const endCodes = subtable + 14;
  const startCodes = endCodes + segmentCount * 2 + 2;
  const deltas = startCodes + segmentCount * 2;
  const rangeOffsets = deltas + segmentCount * 2;

  const covered = new Set<number>();
  for (let segment = 0; segment < segmentCount; segment += 1) {
    const start = view.getUint16(startCodes + segment * 2);
    const end = view.getUint16(endCodes + segment * 2);
    const delta = view.getInt16(deltas + segment * 2);
    const rangeOffsetAt = rangeOffsets + segment * 2;
    const rangeOffset = view.getUint16(rangeOffsetAt);
    for (let code = start; code <= end && code < LAST_CODE_UNIT; code += 1) {
      const glyph =
        rangeOffset === 0
          ? (code + delta) & 0xffff
          : glyphThroughRange(
              view,
              rangeOffsetAt + rangeOffset + (code - start) * 2,
              delta,
            );
      if (glyph !== MISSING_GLYPH) covered.add(code);
    }
  }
  return covered;
}

function glyphThroughRange(view: DataView, at: number, delta: number): number {
  const indexed = view.getUint16(at);
  return indexed === MISSING_GLYPH ? MISSING_GLYPH : (indexed + delta) & 0xffff;
}
