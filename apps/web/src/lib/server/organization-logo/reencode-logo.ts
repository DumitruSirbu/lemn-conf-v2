import "server-only";

import sharp from "sharp";

export const LOGO_UPLOAD_MAX_BYTES = 1024 * 1024;
export const LOGO_MAX_SIDE_PIXELS = 512;
export const LOGO_CONTENT_TYPE = "image/webp";

/** A decoded picture costs memory by its pixels, not its bytes: a small file may declare an enormous one. */
const LOGO_MAX_INPUT_PIXELS = 2048 * 2048;
const LOGO_DECODE_TIMEOUT_SECONDS = 5;

export type LogoRejection = "too-large" | "unsupported-format" | "undecodable";

/** Fixed text: it names the refusal and holds nothing of the file or of the decoder's message. */
export class LogoRejectedError extends Error {
  readonly rejection: LogoRejection;

  constructor(rejection: LogoRejection) {
    super(`The logo was refused: ${rejection}.`);
    this.name = "LogoRejectedError";
    this.rejection = rejection;
  }
}

interface FileSignature {
  readonly offset: number;
  readonly bytes: readonly number[];
}

/** Judged before the decoder sees the file, so it is never asked to read SVG, TIFF, GIF or anything else. */
const ACCEPTED_SIGNATURES: readonly (readonly FileSignature[])[] = [
  [{ offset: 0, bytes: [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a] }],
  [{ offset: 0, bytes: [0xff, 0xd8, 0xff] }],
  [
    { offset: 0, bytes: [0x52, 0x49, 0x46, 0x46] },
    { offset: 8, bytes: [0x57, 0x45, 0x42, 0x50] },
  ],
];

/**
 * A PNG, JPEG or WebP upload as the logo that is stored: WebP, at most `LOGO_MAX_SIDE_PIXELS` on its longer side,
 * turned upright, with no metadata. Only the first frame of an animation is kept. Throws `LogoRejectedError`.
 */
export async function reencodeLogo(upload: Buffer): Promise<Buffer> {
  if (upload.length > LOGO_UPLOAD_MAX_BYTES)
    throw new LogoRejectedError("too-large");
  if (!hasAcceptedSignature(upload))
    throw new LogoRejectedError("unsupported-format");
  return encodeAsStoredLogo(upload);
}

function hasAcceptedSignature(upload: Buffer): boolean {
  return ACCEPTED_SIGNATURES.some((parts) =>
    parts.every(({ offset, bytes }) =>
      bytes.every((byte, index) => upload[offset + index] === byte),
    ),
  );
}

async function encodeAsStoredLogo(upload: Buffer): Promise<Buffer> {
  try {
    return await sharp(upload, {
      autoOrient: true,
      failOn: "warning",
      limitInputPixels: LOGO_MAX_INPUT_PIXELS,
    })
      .resize(LOGO_MAX_SIDE_PIXELS, LOGO_MAX_SIDE_PIXELS, {
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp()
      .timeout({ seconds: LOGO_DECODE_TIMEOUT_SECONDS })
      .toBuffer();
  } catch {
    throw new LogoRejectedError("undecodable");
  }
}
