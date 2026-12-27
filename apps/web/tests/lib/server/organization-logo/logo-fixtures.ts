// Files the logo re-encoder is asked about, generated here so no binary is checked in. Everything is built from
// `sharp` (already a dependency of the app) and from hand-assembled container bytes, so a fixture can carry what
// `sharp` would never write: GPS, a forged size, a second format after the first one's end.
import { crc32 } from "node:zlib";

import sharp from "sharp";

export const PNG_SIGNATURE = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
]);
export const SVG_TEXT =
  '<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64"><script>alert(1)</script><rect width="64" height="64" fill="#f00"/></svg>';
export const GPS_MARKER = "SECRET-GPS-MARKER";
export const TEXT_MARKER = "SECRET-TEXT-MARKER";

export const RED = { r: 255, g: 0, b: 0 } as const;
export const BLUE = { r: 0, g: 0, b: 255 } as const;

export function solidPng(
  width: number,
  height: number,
  background: { r: number; g: number; b: number } = RED,
  compressionLevel = 9,
): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background },
  })
    .png({ compressionLevel })
    .toBuffer();
}

export function solidJpeg(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: RED },
  })
    .jpeg({ quality: 95, chromaSubsampling: "4:4:4" })
    .toBuffer();
}

export function solidWebp(width: number, height: number): Promise<Buffer> {
  return sharp({
    create: { width, height, channels: 3, background: RED },
  })
    .webp({ lossless: true })
    .toBuffer();
}

/** Left half red, right half blue, so an upright check can tell a rotation from a flip. */
export async function redLeftBlueRight(
  width: number,
  height: number,
  format: "png" | "jpeg",
): Promise<Buffer> {
  const pixels = Buffer.alloc(width * height * 3);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const color = x < width / 2 ? RED : BLUE;
      pixels.set([color.r, color.g, color.b], (y * width + x) * 3);
    }
  }
  const image = sharp(pixels, { raw: { width, height, channels: 3 } });
  return format === "png"
    ? image.png().toBuffer()
    : image.jpeg({ quality: 95, chromaSubsampling: "4:4:4" }).toBuffer();
}

/** Three frames of one colour each (red, green, blue), a 64 px square apiece. */
export async function animatedWebp(): Promise<Buffer> {
  const side = 64;
  const frames = 3;
  const pixels = Buffer.alloc(side * side * frames * 3);
  for (let frame = 0; frame < frames; frame++) {
    for (let index = 0; index < side * side; index++) {
      pixels[(frame * side * side + index) * 3 + frame] = 255;
    }
  }
  return sharp(pixels, {
    raw: { width: side, height: side * frames, channels: 3, pageHeight: side },
  })
    .webp({ delay: [100, 100, 100], loop: 0 })
    .toBuffer();
}

export function pngChunk(type: string, data: Buffer): Buffer {
  const head = Buffer.alloc(8);
  head.writeUInt32BE(data.length, 0);
  head.write(type, 4, "latin1");
  const typeAndData = Buffer.concat([head.subarray(4), data]);
  const tail = Buffer.alloc(4);
  tail.writeUInt32BE(crc32(typeAndData), 0);
  return Buffer.concat([head, data, tail]);
}

/** The PNG with `chunk` placed straight after its header chunk, so it precedes the image data. */
export function pngWithChunkBeforeData(png: Buffer, chunk: Buffer): Buffer {
  const afterHeader = PNG_SIGNATURE.length + 4 + 4 + 13 + 4;
  return Buffer.concat([
    png.subarray(0, afterHeader),
    chunk,
    png.subarray(afterHeader),
  ]);
}

/** A little-endian TIFF block holding an orientation and a GPS latitude (the shape an EXIF segment carries). */
export function exifWith(orientation: number): Buffer {
  const ifd0 = Buffer.alloc(2 + 2 * 12 + 4);
  ifd0.writeUInt16LE(2, 0);
  writeEntry(ifd0, 2, 0x0112, 3, 1, orientation);
  writeEntry(ifd0, 14, 0x8825, 4, 1, 8 + ifd0.length);
  const gpsOffset = 8 + ifd0.length;
  const gps = Buffer.alloc(2 + 2 * 12 + 4);
  gps.writeUInt16LE(2, 0);
  writeEntry(gps, 2, 0x0001, 2, 2, 0x4e);
  writeEntry(gps, 14, 0x0002, 5, 3, gpsOffset + gps.length);
  const latitude = Buffer.alloc(24);
  [47, 22, 31].forEach((value, index) => {
    latitude.writeUInt32LE(value, index * 8);
    latitude.writeUInt32LE(1, index * 8 + 4);
  });
  const header = Buffer.from([0x49, 0x49, 0x2a, 0x00, 8, 0, 0, 0]);
  return Buffer.concat([header, ifd0, gps, latitude, Buffer.from(GPS_MARKER)]);
}

function writeEntry(
  target: Buffer,
  offset: number,
  tag: number,
  type: number,
  count: number,
  value: number,
): void {
  target.writeUInt16LE(tag, offset);
  target.writeUInt16LE(type, offset + 2);
  target.writeUInt32LE(count, offset + 4);
  target.writeUInt32LE(value, offset + 8);
}

/** A JPEG with the EXIF block as an APP1 segment straight after the start-of-image marker. */
export function jpegWithExif(jpeg: Buffer, exif: Buffer): Buffer {
  const payload = Buffer.concat([Buffer.from("Exif\0\0", "latin1"), exif]);
  const segment = Buffer.alloc(4);
  segment.writeUInt16BE(0xffe1, 0);
  segment.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([
    jpeg.subarray(0, 2),
    segment,
    payload,
    jpeg.subarray(2),
  ]);
}

/** A JPEG with a comment segment, which a naive copy of "the metadata" would leave in. */
export function jpegWithComment(jpeg: Buffer, comment: string): Buffer {
  const segment = Buffer.alloc(4);
  segment.writeUInt16BE(0xfffe, 0);
  segment.writeUInt16BE(comment.length + 2, 2);
  return Buffer.concat([
    jpeg.subarray(0, 2),
    segment,
    Buffer.from(comment, "latin1"),
    jpeg.subarray(2),
  ]);
}

/** The JPEG whose start-of-frame header declares another size, the data left as it was. */
export function jpegDeclaring(
  jpeg: Buffer,
  width: number,
  height: number,
): Buffer {
  const frameMarkerAt = jpeg.findIndex(
    (byte, index) => byte === 0xff && jpeg[index + 1] === 0xc0,
  );
  if (frameMarkerAt < 0) throw new Error("no baseline frame header");
  const forged = Buffer.from(jpeg);
  forged.writeUInt16BE(height, frameMarkerAt + 5);
  forged.writeUInt16BE(width, frameMarkerAt + 7);
  return forged;
}

/** A PNG whose header declares the size and whose data is a few bytes: nothing a decoder could expand. */
export function pngDeclaring(width: number, height: number): Buffer {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, 2, 0, 0, 0], 8);
  return Buffer.concat([
    PNG_SIGNATURE,
    pngChunk("IHDR", header),
    pngChunk("IDAT", Buffer.from([0x78, 0x9c, 0x63, 0x00, 0x00, 0x00, 0x01])),
    pngChunk("IEND", Buffer.alloc(0)),
  ]);
}

/** A valid RIFF/WebP prefix over bytes that are not a WebP. */
export function riffWebpOver(body: Buffer): Buffer {
  const head = Buffer.alloc(12);
  head.write("RIFF", 0, "latin1");
  head.writeUInt32LE(body.length + 4, 4);
  head.write("WEBP", 8, "latin1");
  return Buffer.concat([head, body]);
}

/** The four-letter names of a WebP's top-level chunks, in order. */
export function webpChunkNames(webp: Buffer): string[] {
  const names: string[] = [];
  let offset = 12;
  while (offset + 8 <= webp.length) {
    names.push(webp.toString("latin1", offset, offset + 4));
    offset +=
      8 + webp.readUInt32LE(offset + 4) + (webp.readUInt32LE(offset + 4) % 2);
  }
  return names;
}
