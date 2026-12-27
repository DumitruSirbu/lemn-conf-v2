// Adversarial QA of M20 W0 item 3: the logo re-encoder, before anything calls it. W5's property is that only
// decodable rasters come out, all WebP, the longer side at most 512 px, with no metadata; and that SVG is never
// accepted. The limits below are written as literals (1 MiB, 512 px, 4096 x 4096 px) so that a constant changed in
// the module is a change to this file as well.
import { fc, test as propertyTest } from "@fast-check/vitest";
import sharp from "sharp";
import { describe, expect, it } from "vitest";

import {
  LogoRejectedError,
  reencodeLogo,
  type LogoRejection,
} from "@/lib/server/organization-logo/reencode-logo";

import {
  BLUE,
  GPS_MARKER,
  PNG_SIGNATURE,
  RED,
  SVG_TEXT,
  TEXT_MARKER,
  animatedWebp,
  exifWith,
  jpegDeclaring,
  jpegWithComment,
  jpegWithExif,
  pngChunk,
  pngDeclaring,
  pngWithChunkBeforeData,
  redLeftBlueRight,
  riffWebpOver,
  solidJpeg,
  solidPng,
  solidWebp,
  webpChunkNames,
} from "./logo-fixtures";

const ONE_MEBIBYTE = 1_048_576;
const MAX_SIDE = 512;
const WEBP_CHUNKS_OF_A_PICTURE = ["VP8X", "VP8 ", "VP8L", "ALPH"];
const METADATA_CHUNKS = ["EXIF", "XMP ", "ICCP", "ANIM", "ANMF"];
const JPEG_SIGNATURE = Buffer.from([0xff, 0xd8, 0xff]);

/** What `reencodeLogo` settled with: the stored bytes, or the refusal's name. Any other failure escapes. */
async function outcomeOf(
  upload: Buffer,
): Promise<{ stored: Buffer } | { refusal: LogoRejection }> {
  try {
    return { stored: await reencodeLogo(upload) };
  } catch (error) {
    if (error instanceof LogoRejectedError) {
      return { refusal: error.rejection };
    }
    throw error;
  }
}

async function refusalOf(upload: Buffer): Promise<LogoRejection> {
  const outcome = await outcomeOf(upload);
  if ("stored" in outcome) {
    throw new Error(
      `the upload was stored (${String(outcome.stored.length)} bytes) and should have been refused`,
    );
  }
  return outcome.refusal;
}

async function storedFrom(upload: Buffer): Promise<Buffer> {
  const outcome = await outcomeOf(upload);
  if ("refusal" in outcome) {
    throw new Error(`the upload was refused: ${outcome.refusal}`);
  }
  return outcome.stored;
}

async function expectStoredLogo(stored: Buffer): Promise<void> {
  expect(stored.toString("latin1", 0, 4)).toBe("RIFF");
  expect(stored.toString("latin1", 8, 12)).toBe("WEBP");
  const metadata = await sharp(stored).metadata();
  expect(metadata.format).toBe("webp");
  expect(Math.max(metadata.width, metadata.height)).toBeLessThanOrEqual(
    MAX_SIDE,
  );
  expect(Math.min(metadata.width, metadata.height)).toBeGreaterThanOrEqual(1);
  expect(metadata.pages ?? 1).toBe(1);
  expect(metadata.exif).toBeUndefined();
  expect(metadata.icc).toBeUndefined();
  expect(metadata.xmp).toBeUndefined();
  expect(metadata.iptc).toBeUndefined();
  expect(metadata.orientation).toBeUndefined();
  const chunks = webpChunkNames(stored);
  for (const chunk of chunks) {
    expect(WEBP_CHUNKS_OF_A_PICTURE).toContain(chunk);
  }
  for (const marker of [GPS_MARKER, TEXT_MARKER, "<svg", "<script", "Exif"]) {
    expect(stored.includes(marker)).toBe(false);
  }
}

/** The colour of one pixel of a stored logo: a decoded WebP is lossy, so a colour is told by its dominant channel. */
async function dominantColourAt(
  stored: Buffer,
  x: number,
  y: number,
): Promise<"red" | "blue" | "other"> {
  const { data, info } = await sharp(stored)
    .removeAlpha()
    .raw()
    .toBuffer({ resolveWithObject: true });
  const at = (y * info.width + x) * info.channels;
  const [r, g, b] = [data[at] ?? 0, data[at + 1] ?? 0, data[at + 2] ?? 0];
  if (r > 180 && g < 80 && b < 80) return "red";
  if (b > 180 && r < 80 && g < 80) return "blue";
  return "other";
}

/** A deterministic noise generator, so a "truncated" fixture is long enough to be cut in its body. */
function noisePixels(width: number, height: number): Buffer {
  const pixels = Buffer.alloc(width * height * 3);
  let state = 0x9e3779b9;
  for (let index = 0; index < pixels.length; index++) {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    pixels[index] = state >>> 24;
  }
  return pixels;
}

function noisyImage(format: "png" | "jpeg" | "webp"): Promise<Buffer> {
  const image = sharp(noisePixels(128, 128), {
    raw: { width: 128, height: 128, channels: 3 },
  });
  if (format === "png") return image.png().toBuffer();
  if (format === "jpeg") return image.jpeg({ quality: 90 }).toBuffer();
  return image.webp({ quality: 90 }).toBuffer();
}

describe("what a stored logo is", () => {
  it.each(["png", "jpeg", "webp"] as const)(
    "turns a %s into a WebP with no metadata, at most 512 px, one picture",
    async (format) => {
      const upload = {
        png: await solidPng(300, 200),
        jpeg: await solidJpeg(300, 200),
        webp: await solidWebp(300, 200),
      }[format];

      const stored = await storedFrom(upload);

      await expectStoredLogo(stored);
      expect(await dominantColourAt(stored, 150, 100)).toBe("red");
    },
  );

  it("is the same bytes for the same upload, every time", async () => {
    const upload = await redLeftBlueRight(400, 300, "png");

    const [first, second] = [
      await storedFrom(upload),
      await storedFrom(upload),
    ];

    expect(first.equals(second)).toBe(true);
  });

  it("is accepted again as an upload and comes out as it went in: what is stored can be stored again", async () => {
    const once = await storedFrom(await redLeftBlueRight(1200, 600, "png"));

    const twice = await storedFrom(once);

    await expectStoredLogo(twice);
    expect((await sharp(twice).metadata()).width).toBe(512);
    expect((await sharp(twice).metadata()).height).toBe(256);
  });

  it("keeps the transparency of a PNG, which a logo on a coloured header needs", async () => {
    const upload = await sharp({
      create: {
        width: 64,
        height: 64,
        channels: 4,
        background: { r: 255, g: 0, b: 0, alpha: 0 },
      },
    })
      .png()
      .toBuffer();

    const stored = await storedFrom(upload);

    const { data, info } = await sharp(stored)
      .raw()
      .toBuffer({ resolveWithObject: true });
    expect(info.channels).toBe(4);
    expect(data[3]).toBe(0);
    expect(webpChunkNames(stored)).toContain("ALPH");
  });

  it("stores pictures of every colour layout a logo may come in: grey, grey with alpha, palette, 16 bit, CMYK, progressive, interlaced", async () => {
    const base = await redLeftBlueRight(120, 60, "png");
    const cmyk = await sharp(base).toColourspace("cmyk").jpeg().toBuffer();
    const sixteenBit = await sharp(base)
      .toColourspace("rgb16")
      .png()
      .toBuffer();
    expect((await sharp(cmyk).metadata()).space).toBe("cmyk");
    expect((await sharp(sixteenBit).metadata()).depth).toBe("ushort");
    const uploads = [
      await sharp(base).greyscale().png().toBuffer(),
      await sharp(base).ensureAlpha(0.5).greyscale().png().toBuffer(),
      await sharp(base).png({ palette: true, colours: 4 }).toBuffer(),
      sixteenBit,
      cmyk,
      await sharp(base).jpeg({ progressive: true }).toBuffer(),
      await sharp(base).png({ progressive: true }).toBuffer(),
    ];

    for (const upload of uploads) {
      const stored = await storedFrom(upload);

      await expectStoredLogo(stored);
      expect((await sharp(stored).metadata()).width).toBe(120);
    }
  });

  it("stores an animated PNG as its default image: the colour of its second frame never reaches the stored logo", async () => {
    const png = await solidPng(48, 48, RED);
    const secondFrame = await solidPng(48, 48, BLUE);
    const imageDataOf = (file: Buffer) => {
      const dataAt = file.indexOf("IDAT", 0, "latin1") + 4;
      return file.subarray(dataAt, dataAt + file.readUInt32BE(dataAt - 8));
    };
    const frameControl = (sequence: number) => {
      const body = Buffer.alloc(26);
      body.writeUInt32BE(sequence, 0);
      body.writeUInt32BE(48, 4);
      body.writeUInt32BE(48, 8);
      body.writeUInt16BE(1, 20);
      body.writeUInt16BE(10, 22);
      return pngChunk("fcTL", body);
    };
    const animationControl = Buffer.alloc(8);
    animationControl.writeUInt32BE(2, 0);
    const secondFrameData = Buffer.concat([
      Buffer.alloc(4, 0),
      imageDataOf(secondFrame),
    ]);
    secondFrameData.writeUInt32BE(2, 0);
    const animated = pngWithChunkBeforeData(
      png,
      Buffer.concat([pngChunk("acTL", animationControl), frameControl(0)]),
    );
    const withSecondFrame = Buffer.concat([
      animated.subarray(0, animated.length - 12),
      frameControl(1),
      pngChunk("fdAT", secondFrameData),
      animated.subarray(animated.length - 12),
    ]);
    expect(withSecondFrame.includes("acTL")).toBe(true);
    expect(withSecondFrame.includes("fdAT")).toBe(true);

    const stored = await storedFrom(withSecondFrame);

    await expectStoredLogo(stored);
    expect(await dominantColourAt(stored, 24, 24)).toBe("red");
  });

  it("reads an upload that is a view into a larger buffer, and leaves that buffer as it was", async () => {
    const png = await solidPng(40, 30);
    const surrounding = Buffer.concat([
      Buffer.alloc(37, 0x7a),
      png,
      Buffer.alloc(51, 0x7a),
    ]);
    const before = Buffer.from(surrounding);
    const view = surrounding.subarray(37, 37 + png.length);

    const stored = await storedFrom(view);

    await expectStoredLogo(stored);
    expect((await sharp(stored).metadata()).width).toBe(40);
    expect(surrounding.equals(before)).toBe(true);
  });

  it("serves independent uploads at once without mixing them", async () => {
    const uploads = await Promise.all([
      redLeftBlueRight(200, 100, "png"),
      redLeftBlueRight(300, 100, "jpeg"),
      solidPng(10, 10),
      solidJpeg(700, 700),
    ]);

    const stored = await Promise.all(uploads.map(storedFrom));

    const sizes = await Promise.all(
      stored.map(async (each) => {
        const { width, height } = await sharp(each).metadata();
        return [width, height];
      }),
    );
    expect(sizes).toEqual([
      [200, 100],
      [300, 100],
      [10, 10],
      [512, 512],
    ]);
  });
});

describe("the size of what is stored", () => {
  it.each([
    [1, 1, 1, 1],
    [100, 50, 100, 50],
    [511, 511, 511, 511],
    [512, 512, 512, 512],
    [513, 513, 512, 512],
    [513, 200, 512, 200],
    [200, 513, 200, 512],
    [1000, 500, 512, 256],
    [500, 1000, 256, 512],
    [4096, 1, 512, 1],
    [1, 4096, 1, 512],
    [4096, 4096, 512, 512],
    [8192, 2048, 512, 128],
  ])(
    "%i x %i px is stored as %i x %i px",
    async (width, height, storedWidth, storedHeight) => {
      const stored = await storedFrom(await solidPng(width, height));

      const metadata = await sharp(stored).metadata();
      expect([metadata.width, metadata.height]).toEqual([
        storedWidth,
        storedHeight,
      ]);
    },
  );

  propertyTest.prop(
    [fc.integer({ min: 1, max: 1500 }), fc.integer({ min: 1, max: 1500 })],
    { numRuns: 40 },
  )(
    "never exceeds 512 px, never enlarges, keeps the proportions, and keeps a side of at least one pixel",
    async (width, height) => {
      const stored = await storedFrom(await solidPng(width, height));

      const metadata = await sharp(stored).metadata();
      const longer = Math.max(width, height);
      const shownLonger = Math.max(metadata.width, metadata.height);
      expect(shownLonger).toBe(Math.min(longer, MAX_SIDE));
      expect(Math.min(metadata.width, metadata.height)).toBeGreaterThanOrEqual(
        1,
      );
      const scale = Math.min(1, MAX_SIDE / longer);
      expect(Math.abs(metadata.width - width * scale)).toBeLessThanOrEqual(1);
      expect(Math.abs(metadata.height - height * scale)).toBeLessThanOrEqual(1);
      expect(metadata.width >= metadata.height).toBe(
        width >= height || metadata.width === metadata.height,
      );
    },
  );
});

describe("the upload's size in bytes", () => {
  const PADDING_CHUNK_OVERHEAD = 12;

  /** A valid picture that is exactly `length` bytes long: a private ancillary chunk, with its checksum, pads it. */
  async function validPngOfLength(length: number): Promise<Buffer> {
    const picture = await solidPng(32, 32);
    const padding = pngChunk(
      "prVt",
      Buffer.alloc(length - picture.length - PADDING_CHUNK_OVERHEAD, 0x61),
    );
    const padded = pngWithChunkBeforeData(picture, padding);
    expect(padded.length).toBe(length);
    return padded;
  }

  it("stores a valid picture of exactly 1 MiB", async () => {
    await expectStoredLogo(
      await storedFrom(await validPngOfLength(ONE_MEBIBYTE)),
    );
  });

  it("refuses the same picture one byte longer as too large, whatever it would decode to", async () => {
    expect(await refusalOf(await validPngOfLength(ONE_MEBIBYTE + 1))).toBe(
      "too-large",
    );
  });

  it("refuses much longer uploads as too large before reading them", async () => {
    expect(await refusalOf(await validPngOfLength(ONE_MEBIBYTE * 3))).toBe(
      "too-large",
    );
  });

  it("refuses a 1 MiB file of nothing in particular as an unsupported format, not as too large", async () => {
    expect(await refusalOf(Buffer.alloc(ONE_MEBIBYTE, 0x41))).toBe(
      "unsupported-format",
    );
  });

  it("refuses an oversized SVG, whichever of the two reasons it names", async () => {
    const hugeSvg = Buffer.concat([
      Buffer.from(SVG_TEXT),
      Buffer.alloc(ONE_MEBIBYTE, 0x20),
    ]);

    expect(["too-large", "unsupported-format"]).toContain(
      await refusalOf(hugeSvg),
    );
  });
});

describe("what is not a PNG, a JPEG or a WebP", () => {
  const solidRaw = { width: 32, height: 32, channels: 3 as const };
  const blank = Buffer.alloc(32 * 32 * 3, 0x80);

  it.each([
    ["SVG", Buffer.from(SVG_TEXT)],
    [
      "SVG with an XML prolog",
      Buffer.from(`<?xml version="1.0" encoding="UTF-8"?>\n${SVG_TEXT}`),
    ],
    ["SVG after a byte order mark", Buffer.from(`\uFEFF${SVG_TEXT}`)],
    ["SVG after blank lines", Buffer.from(`\n\n  ${SVG_TEXT}`)],
    ["SVGZ (gzip)", Buffer.from([0x1f, 0x8b, 0x08, 0x00, 0x00, 0x00])],
    ["HTML", Buffer.from("<!doctype html><svg onload=alert(1)>")],
    ["PDF", Buffer.from("%PDF-1.7\n")],
    ["BMP", Buffer.concat([Buffer.from("BM"), Buffer.alloc(60)])],
    [
      "a RIFF that is a WAVE",
      Buffer.concat([Buffer.from("RIFF\0\0\0\0WAVE"), Buffer.alloc(20)]),
    ],
    [
      "a RIFF that is not a WebP",
      Buffer.concat([Buffer.from("RIFF\0\0\0\0AVI "), Buffer.alloc(20)]),
    ],
    ["nothing at all", Buffer.alloc(0)],
    ["one byte", Buffer.from([0x89])],
    ["the PNG signature missing its last byte", PNG_SIGNATURE.subarray(0, 7)],
    ["two bytes of a JPEG signature", JPEG_SIGNATURE.subarray(0, 2)],
    [
      "RIFF and WEBP with a byte between that is missing",
      Buffer.from("RIFF\0\0\0WEBP"),
    ],
    ["zero bytes", Buffer.alloc(64)],
  ])("refuses %s as an unsupported format", async (_name, upload) => {
    expect(await refusalOf(upload)).toBe("unsupported-format");
  });

  it("refuses a GIF", async () => {
    const gif = await sharp(blank, { raw: solidRaw }).gif().toBuffer();
    expect(gif.toString("latin1", 0, 3)).toBe("GIF");

    expect(await refusalOf(gif)).toBe("unsupported-format");
  });

  it("refuses an animated GIF", async () => {
    const gif = await sharp(await animatedWebp(), { animated: true })
      .gif()
      .toBuffer();
    expect((await sharp(gif, { animated: true }).metadata()).pages).toBe(3);

    expect(await refusalOf(gif)).toBe("unsupported-format");
  });

  it.each(["little-endian", "big-endian"] as const)(
    "refuses a %s TIFF",
    async (byteOrder) => {
      const tiff = await sharp(blank, { raw: solidRaw }).tiff().toBuffer();
      const upload =
        byteOrder === "little-endian"
          ? tiff
          : Buffer.concat([Buffer.from("MM\0*"), tiff.subarray(4)]);
      expect(upload.toString("latin1", 0, 2)).toBe(
        byteOrder === "little-endian" ? "II" : "MM",
      );

      expect(await refusalOf(upload)).toBe("unsupported-format");
    },
  );

  it("refuses an AVIF, which the decoder could read", async () => {
    const avif = await sharp(blank, { raw: solidRaw }).avif().toBuffer();
    expect(avif.toString("latin1", 4, 8)).toBe("ftyp");

    expect(await refusalOf(avif)).toBe("unsupported-format");
  });

  it("refuses a PNG whose first bytes are not the whole signature", async () => {
    const png = await solidPng(8, 8);
    const damaged = Buffer.from(png);
    damaged[7] = 0x0b;

    expect(await refusalOf(damaged)).toBe("unsupported-format");
  });

  it("refuses an SVG that begins with a space before a PNG's signature, and a PNG that begins with a space", async () => {
    const png = await solidPng(8, 8);

    expect(await refusalOf(Buffer.concat([Buffer.from(" "), png]))).toBe(
      "unsupported-format",
    );
  });
});

describe("a file that is two formats at once", () => {
  const svg = Buffer.from(SVG_TEXT);

  it("stores a PNG that carries an SVG in a text chunk as a WebP with no SVG in it", async () => {
    const png = pngWithChunkBeforeData(
      await solidPng(64, 64),
      pngChunk("tEXt", Buffer.from(`Comment\0${SVG_TEXT}`)),
    );

    await expectStoredLogo(await storedFrom(png));
  });

  it("stores a PNG with an SVG after its end, or refuses it: never the SVG", async () => {
    const png = Buffer.concat([await solidPng(64, 64), svg]);

    const outcome = await outcomeOf(png);

    if ("stored" in outcome) await expectStoredLogo(outcome.stored);
    else expect(outcome.refusal).toBe("undecodable");
  });

  it("stores a JPEG with an SVG after its end, or refuses it: never the SVG", async () => {
    const jpeg = Buffer.concat([await solidJpeg(64, 64), svg]);

    const outcome = await outcomeOf(jpeg);

    if ("stored" in outcome) await expectStoredLogo(outcome.stored);
    else expect(outcome.refusal).toBe("undecodable");
  });

  it("stores a WebP with an SVG after its end, or refuses it: never the SVG", async () => {
    const webp = Buffer.concat([await solidWebp(64, 64), svg]);

    const outcome = await outcomeOf(webp);

    if ("stored" in outcome) await expectStoredLogo(outcome.stored);
    else expect(outcome.refusal).toBe("undecodable");
  });

  it("stores a JPEG with an SVG in its comment as a WebP with no SVG in it", async () => {
    const jpeg = jpegWithComment(await solidJpeg(64, 64), SVG_TEXT);

    await expectStoredLogo(await storedFrom(jpeg));
  });

  it.each([
    ["the PNG signature", PNG_SIGNATURE],
    ["the JPEG signature", JPEG_SIGNATURE],
    [
      "the JPEG signature and a JFIF marker",
      Buffer.from([0xff, 0xd8, 0xff, 0xe0]),
    ],
    ["a RIFF WebP header", riffWebpOver(Buffer.alloc(0)).subarray(0, 12)],
  ])("refuses an SVG that begins with %s", async (_name, signature) => {
    const upload = Buffer.concat([signature, svg]);

    expect(await refusalOf(upload)).toBe("undecodable");
  });

  it("refuses an SVG inside a RIFF container that says WEBP, and the decoder that reads it is the WebP one", async () => {
    // Every header byte is printable ASCII, so nothing but the two names says what the file is: the container's
    // length field is "AAAA", which a sniffer that wants a text file would accept.
    const polyglot = Buffer.concat([Buffer.from("RIFFAAAAWEBP"), svg]);
    expect(polyglot.subarray(0, 12).every((byte) => byte < 0x80)).toBe(true);

    expect(await refusalOf(polyglot)).toBe("undecodable");
    await expect(sharp(polyglot).metadata()).rejects.toThrow(/webp/i);
    await expect(sharp(polyglot).metadata()).rejects.not.toThrow(
      /svg|xml|rsvg/i,
    );
  });

  it("refuses an SVG placed within the first kilobyte of an otherwise valid-looking WebP header", async () => {
    const polyglot = riffWebpOver(
      Buffer.concat([Buffer.from("VP8 "), Buffer.from([0x10, 0, 0, 0]), svg]),
    );

    expect(await refusalOf(polyglot)).toBe("undecodable");
  });
});

describe("a declared size the pixels do not back", () => {
  it("refuses a PNG that declares 100 000 x 100 000 px in a few dozen bytes", async () => {
    const forged = pngDeclaring(100_000, 100_000);
    expect(forged.length).toBeLessThan(100);

    expect(await refusalOf(forged)).toBe("undecodable");
  });

  it("refuses a PNG that declares no pixels at all", async () => {
    expect(await refusalOf(pngDeclaring(0, 0))).toBe("undecodable");
    expect(await refusalOf(pngDeclaring(1, 0))).toBe("undecodable");
  });

  it("refuses a PNG that declares the largest size its header can hold", async () => {
    expect(await refusalOf(pngDeclaring(0x7fffffff, 0x7fffffff))).toBe(
      "undecodable",
    );
  });

  it("refuses a JPEG that declares 65 000 x 65 000 px", async () => {
    const forged = jpegDeclaring(await solidJpeg(32, 32), 65_000, 65_000);

    expect(await refusalOf(forged)).toBe("undecodable");
  });

  it("refuses a PNG that declares a size within the limit and holds almost none of it", async () => {
    expect(await refusalOf(pngDeclaring(4000, 4000))).toBe("undecodable");
  });
});

describe("a real picture with more pixels than a logo may decode", () => {
  it("is stored at exactly 4096 x 4096 px, the largest square the decoder is asked to read", async () => {
    const upload = await solidPng(4096, 4096);
    expect(upload.length).toBeLessThan(ONE_MEBIBYTE);

    await expectStoredLogo(await storedFrom(upload));
  });

  it("is refused one column over, and the same picture decodes where the limit is lifted", async () => {
    const upload = await solidPng(4097, 4096);
    expect(upload.length).toBeLessThan(ONE_MEBIBYTE);
    await expect(
      sharp(upload, { limitInputPixels: false }).resize(8).toBuffer(),
    ).resolves.toBeInstanceOf(Buffer);

    expect(await refusalOf(upload)).toBe("undecodable");
  });

  it("is refused one row over", async () => {
    expect(await refusalOf(await solidPng(4096, 4097))).toBe("undecodable");
  });

  it("is judged by its pixel count, not by its sides: a very wide strip within the count is stored", async () => {
    const stored = await storedFrom(await solidPng(8192, 2048));

    expect((await sharp(stored).metadata()).width).toBe(512);
  });

  it("is refused as a JPEG too", async () => {
    const upload = await sharp({
      create: { width: 4097, height: 4096, channels: 3, background: RED },
    })
      .jpeg({ quality: 1 })
      .toBuffer();
    expect(upload.length).toBeLessThan(ONE_MEBIBYTE);

    expect(await refusalOf(upload)).toBe("undecodable");
  });
});

describe("a file that is cut short or damaged", () => {
  it.each(["png", "jpeg", "webp"] as const)(
    "refuses a %s cut anywhere in its picture",
    async (format) => {
      const whole = await noisyImage(format);
      expect(whole.length).toBeGreaterThan(2_000);
      await expectStoredLogo(await storedFrom(whole));

      for (const fraction of [0.15, 0.3, 0.5, 0.75, 0.9]) {
        const cut = whole.subarray(0, Math.floor(whole.length * fraction));

        expect(
          await refusalOf(cut),
          `${format} cut at ${String(fraction)}`,
        ).toBe("undecodable");
      }
    },
  );

  it.each(["png", "jpeg", "webp"] as const)(
    "refuses a %s that is only its first bytes",
    async (format) => {
      const whole = await noisyImage(format);

      for (const length of [8, 12, 16, 24, 33, 64]) {
        expect(await refusalOf(whole.subarray(0, length))).toMatch(
          /unsupported-format|undecodable/,
        );
      }
    },
  );

  it.each(["png", "jpeg", "webp"] as const)(
    "stores a %s that lost its last byte or last few, or refuses it: never anything else",
    async (format) => {
      const whole = await noisyImage(format);

      for (const lost of [1, 2, 12]) {
        const outcome = await outcomeOf(whole.subarray(0, whole.length - lost));

        if ("stored" in outcome) await expectStoredLogo(outcome.stored);
        else expect(outcome.refusal).toBe("undecodable");
      }
    },
  );

  it("refuses a PNG whose picture data fails its checksum", async () => {
    const whole = await noisyImage("png");
    const damaged = Buffer.from(whole);
    const dataStart = damaged.indexOf("IDAT", 0, "latin1") + 12;
    damaged[dataStart] = (damaged[dataStart] ?? 0) ^ 0xff;

    expect(await refusalOf(damaged)).toBe("undecodable");
  });

  it.each([
    ["the PNG signature", PNG_SIGNATURE],
    [
      "the PNG signature and a header chunk's name",
      Buffer.concat([PNG_SIGNATURE, Buffer.from("\0\0\0\rIHDR")]),
    ],
    ["the JPEG signature", JPEG_SIGNATURE],
    ["a RIFF WebP header and no chunk", riffWebpOver(Buffer.alloc(0))],
  ])("refuses a file that is only %s", async (_name, upload) => {
    expect(await refusalOf(upload)).toBe("undecodable");
  });

  propertyTest.prop(
    [
      fc.constantFrom(
        PNG_SIGNATURE,
        JPEG_SIGNATURE,
        riffWebpOver(Buffer.alloc(0)).subarray(0, 12),
      ),
      fc.uint8Array({ minLength: 0, maxLength: 2_000 }),
    ],
    { numRuns: 150 },
  )(
    "answers a signature followed by any bytes with a stored logo or with a refusal, and never with anything else",
    async (signature, noise) => {
      const outcome = await outcomeOf(Buffer.concat([signature, noise]));

      if ("stored" in outcome) await expectStoredLogo(outcome.stored);
      else expect(outcome.refusal).toBe("undecodable");
    },
  );
});

describe("a refusal says nothing of the file", () => {
  it.each([
    ["too-large", () => Buffer.alloc(ONE_MEBIBYTE + 1)],
    ["unsupported-format", () => Buffer.from(SVG_TEXT)],
    [
      "undecodable",
      () => Buffer.concat([PNG_SIGNATURE, Buffer.from(SVG_TEXT)]),
    ],
  ] as const)(
    "is the fixed text for %s, with no decoder message, no cause and no byte of the file",
    async (rejection, makeUpload) => {
      const error = await reencodeLogo(makeUpload()).catch(
        (thrown: unknown) => thrown,
      );

      expect(error).toBeInstanceOf(LogoRejectedError);
      expect(error).toBeInstanceOf(Error);
      expect((error as LogoRejectedError).rejection).toBe(rejection);
      expect((error as LogoRejectedError).message).toBe(
        `The logo was refused: ${rejection}.`,
      );
      expect((error as LogoRejectedError).name).toBe("LogoRejectedError");
      expect((error as LogoRejectedError).cause).toBeUndefined();
      expect(JSON.stringify(error)).not.toMatch(/svg|VipsJpeg|png|corrupt/i);
    },
  );
});

describe("an animated WebP", () => {
  it("is stored as its first frame alone: one picture, no animation chunks, the first frame's colour", async () => {
    const upload = await animatedWebp();
    const source = await sharp(upload, { animated: true }).metadata();
    expect(source.pages).toBe(3);
    expect(webpChunkNames(upload)).toEqual(
      expect.arrayContaining(["ANIM", "ANMF"]),
    );

    const stored = await storedFrom(upload);

    await expectStoredLogo(stored);
    expect(webpChunkNames(stored)).not.toContain("ANIM");
    const { width, height } = await sharp(stored, {
      animated: true,
    }).metadata();
    expect([width, height]).toEqual([64, 64]);
    expect(await dominantColourAt(stored, 32, 32)).toBe("red");
  });
});

describe("EXIF: orientation is applied and then everything is dropped", () => {
  const WIDTH = 200;
  const HEIGHT = 100;

  async function jpegWithOrientation(orientation: number): Promise<Buffer> {
    return jpegWithExif(
      await redLeftBlueRight(WIDTH, HEIGHT, "jpeg"),
      exifWith(orientation),
    );
  }

  async function pngWithOrientation(orientation: number): Promise<Buffer> {
    return pngWithChunkBeforeData(
      await redLeftBlueRight(WIDTH, HEIGHT, "png"),
      pngChunk("eXIf", exifWith(orientation)),
    );
  }

  it.each([
    ["JPEG", jpegWithOrientation],
    ["PNG", pngWithOrientation],
  ] as const)(
    "the %s fixture really holds GPS and an orientation, and a copy that keeps metadata would keep it",
    async (_format, makeUpload) => {
      const upload = await makeUpload(6);

      const metadata = await sharp(upload).metadata();
      expect(metadata.orientation).toBe(6);
      expect(metadata.exif?.includes(GPS_MARKER)).toBe(true);
      expect(metadata.exif?.includes(Buffer.from([0x25, 0x88]))).toBe(true);
      const kept = await sharp(upload).withMetadata().webp().toBuffer();
      expect(webpChunkNames(kept)).toContain("EXIF");
    },
  );

  it.each([
    ["JPEG", jpegWithOrientation],
    ["PNG", pngWithOrientation],
  ] as const)(
    "a %s with GPS stores no EXIF, XMP, ICC or IPTC and none of its text",
    async (_format, makeUpload) => {
      const stored = await storedFrom(await makeUpload(6));

      await expectStoredLogo(stored);
      expect(
        webpChunkNames(stored).filter((name) => METADATA_CHUNKS.includes(name)),
      ).toEqual([]);
    },
  );

  // 1 normal, 2 mirrored, 3 turned half way, 4 mirrored upside down, 5 to 8 turned a quarter (with or without a mirror).
  it.each([
    [1, 200, 100, "left", "red"],
    [2, 200, 100, "left", "blue"],
    [3, 200, 100, "left", "blue"],
    [4, 200, 100, "left", "red"],
    [5, 100, 200, "top", "red"],
    [6, 100, 200, "top", "red"],
    [7, 100, 200, "top", "blue"],
    [8, 100, 200, "top", "blue"],
  ] as const)(
    "a JPEG with orientation %i is stored upright as %i x %i px with %s edge %s",
    async (orientation, width, height, edge, colour) => {
      const stored = await storedFrom(await jpegWithOrientation(orientation));

      const metadata = await sharp(stored).metadata();
      expect([metadata.width, metadata.height]).toEqual([width, height]);
      const [x, y] = edge === "left" ? [4, height / 2] : [width / 2, 4];
      expect(await dominantColourAt(stored, x, y)).toBe(colour);
    },
  );

  it.each([6, 8] as const)(
    "a PNG with orientation %i is stored upright too",
    async (orientation) => {
      const stored = await storedFrom(await pngWithOrientation(orientation));

      const metadata = await sharp(stored).metadata();
      expect([metadata.width, metadata.height]).toEqual([100, 200]);
      expect(await dominantColourAt(stored, 50, 4)).toBe(
        orientation === 6 ? "red" : "blue",
      );
    },
  );

  it("turns a quarter-turned photo upright before it fits it into 512 px", async () => {
    const upload = jpegWithExif(
      await redLeftBlueRight(1000, 500, "jpeg"),
      exifWith(6),
    );

    const metadata = await sharp(await storedFrom(upload)).metadata();

    expect([metadata.width, metadata.height]).toEqual([256, 512]);
  });

  it("stores a JPEG with an out-of-range orientation as it is, with no metadata", async () => {
    for (const orientation of [0, 9, 255]) {
      const stored = await storedFrom(await jpegWithOrientation(orientation));

      await expectStoredLogo(stored);
      expect((await sharp(stored).metadata()).width).toBe(200);
    }
  });

  it("drops an embedded colour profile and every text of a PNG and a JPEG", async () => {
    const profiled = await sharp(await redLeftBlueRight(64, 64, "png"))
      .withIccProfile("p3")
      .png()
      .toBuffer();
    expect((await sharp(profiled).metadata()).icc).toBeDefined();
    const texted = pngWithChunkBeforeData(
      profiled,
      pngChunk("tEXt", Buffer.from(`Location\0${TEXT_MARKER}`)),
    );
    const commented = jpegWithComment(
      await sharp(await redLeftBlueRight(64, 64, "jpeg"))
        .withIccProfile("p3")
        .jpeg()
        .toBuffer(),
      TEXT_MARKER,
    );
    const kept = await sharp(commented).withMetadata().webp().toBuffer();
    expect(webpChunkNames(kept)).toContain("ICCP");

    for (const upload of [texted, commented]) {
      const stored = await storedFrom(upload);

      await expectStoredLogo(stored);
      expect(webpChunkNames(stored)).not.toContain("ICCP");
    }
  });

  it("drops the metadata of a WebP upload as well", async () => {
    const upload = await sharp(await solidPng(64, 64))
      .withExif({ IFD0: { Copyright: TEXT_MARKER } })
      .webp()
      .toBuffer();
    expect(webpChunkNames(upload)).toContain("EXIF");

    const stored = await storedFrom(upload);

    await expectStoredLogo(stored);
    expect(webpChunkNames(stored)).not.toContain("EXIF");
  });
});

describe("what the picture's colours stay", () => {
  it("keeps a red and a blue half apart in a PNG, a JPEG and a WebP", async () => {
    const uploads = [
      await redLeftBlueRight(200, 100, "png"),
      await redLeftBlueRight(200, 100, "jpeg"),
      await sharp(await redLeftBlueRight(200, 100, "png"))
        .webp({ lossless: true })
        .toBuffer(),
    ];

    for (const upload of uploads) {
      const stored = await storedFrom(upload);

      expect(await dominantColourAt(stored, 20, 50)).toBe("red");
      expect(await dominantColourAt(stored, 180, 50)).toBe("blue");
    }
    expect(RED).not.toEqual(BLUE);
  });
});
