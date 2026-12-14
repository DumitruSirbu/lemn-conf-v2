import "server-only";

import {
  isShowablePresetName,
  MAX_PRESET_THUMBNAIL_BYTES,
  type PresetThumbnailType,
} from "@lemnaria/configurator-domain";
import {
  isDesignRevision,
  type DesignRevision,
  type OrganizationId,
} from "@lemnaria/persistence";
import type { NextRequest, NextResponse } from "next/server";

import { payloadTooLargeResponse } from "@/lib/server/design-errors";
import {
  presetImageRefusedResponse,
  presetNameRefusedResponse,
  presetRequestInvalidResponse,
  writesPresetSaveLine,
  type RefusalWriter,
} from "@/lib/server/preset/preset-save-responses";
import { checkThumbnail } from "@/lib/server/preset/thumbnail-check";
import { readUtf8BodyWithLimit } from "@/lib/server/read-body-with-limit";

/**
 * What a preset save carries (ADR 0112 decision 3): the revision the editor shows as saved, an
 * optional name, the declared type of the image and the image itself, in base64 because the body reader decodes text.
 * It carries no design, and a key the request holds beyond these four is never read, so a body carrying a `design` is
 * not refused and changes nothing.
 *
 * ```json
 * { "revision": "7", "name": "Optional name", "imageType": "image/webp", "image": "<base64>" }
 * ```
 */
export interface PresetSaveBody {
  readonly revision: DesignRevision;
  /** The name as it arrived, or absent: the rule is applied by `checkPresetSubmission`, after the stored design is
   *  known to be the author's. */
  readonly name: string | undefined;
  readonly imageType: unknown;
  /** The image's base64 text as it arrived, likewise unchecked. */
  readonly image: string;
  /** What the body said of the preset's content revision, unchecked: only a preset update reads it
   *  (`expectedContentRevisionOf`), and a save never does. */
  readonly expectedContentRevision: unknown;
}

export type PresetSaveBodyOutcome =
  | { readonly ok: true; readonly body: PresetSaveBody }
  | { readonly ok: false; readonly response: NextResponse };

/** What a save keeps of its body once the name and the image have passed their rules. */
export interface PresetSubmission {
  /** The name after NFC and trim, or nothing when it was empty: the name is then generated where it is shown. */
  readonly typedName: string | undefined;
  readonly image: Uint8Array;
  readonly imageType: PresetThumbnailType;
}

/** What a preset's image is once it has passed the strict base64 and the thumbnail check. */
export interface CheckedPresetImage {
  readonly image: Uint8Array;
  readonly imageType: PresetThumbnailType;
}

export type PresetImageOutcome =
  | ({ readonly ok: true } & CheckedPresetImage)
  | { readonly ok: false };

export type PresetSubmissionOutcome =
  | { readonly ok: true; readonly submission: PresetSubmission }
  | { readonly ok: false; readonly response: NextResponse };

/** Base64 spends four characters on three bytes, rounded up. */
const BASE64_CHARACTERS_PER_THREE_BYTES = 4;
const BYTES_PER_BASE64_GROUP = 3;
const ENVELOPE_ALLOWANCE_BYTES = 8 * 1024;

/**
 * The most a preset body may be: the largest image's base64 and an allowance for the rest, so an image one byte over
 * its cap still arrives and is refused as an image (`422`), and a body of any other size is cut off at the limit
 * (`413`) before it is held whole. The preset from a kitchen shares it: its body is smaller (no name, no revision), and
 * the allowance only makes the cut-off a little more generous there.
 */
export const MAX_PRESET_SAVE_BODY_BYTES =
  Math.ceil(MAX_PRESET_THUMBNAIL_BYTES / BYTES_PER_BASE64_GROUP) *
    BASE64_CHARACTERS_PER_THREE_BYTES +
  ENVELOPE_ALLOWANCE_BYTES;

/** The bound on a name before it is normalised, far above any name the rule accepts (`MAX_PRESET_NAME_CHARACTERS`), so a
 *  name is refused before the route normalises it and not after a caller has made it normalise a megabyte. */
const LONGEST_NAME_TEXT_UNITS = 1024;

const STRICT_BASE64 = /^[A-Za-z0-9+/]*={0,2}$/;

export async function readPresetSaveBody(
  organization: OrganizationId,
  request: NextRequest,
): Promise<PresetSaveBodyOutcome> {
  const write = writesPresetSaveLine(organization);
  const raw = await readUtf8BodyWithLimit(
    request.body,
    MAX_PRESET_SAVE_BODY_BYTES,
  );
  if (!raw.ok) {
    return refused(
      raw.failure === "too-large"
        ? payloadTooLargeResponse()
        : presetRequestInvalidResponse(write),
    );
  }
  const fields = fieldsOf(raw.value);
  if (fields === undefined) return refused(presetRequestInvalidResponse(write));
  return bodyOf(fields, write);
}

interface Fields {
  readonly revision: unknown;
  readonly name: unknown;
  readonly imageType: unknown;
  readonly image: unknown;
  readonly expectedContentRevision: unknown;
}

function fieldsOf(text: string): Fields | undefined {
  const parsed = parseJson(text);
  if (typeof parsed !== "object" || parsed === null || Array.isArray(parsed)) {
    return undefined;
  }
  const record = parsed as Partial<Fields>;
  return {
    revision: record.revision,
    name: record.name,
    imageType: record.imageType,
    image: record.image,
    expectedContentRevision: record.expectedContentRevision,
  };
}

function bodyOf(fields: Fields, write: RefusalWriter): PresetSaveBodyOutcome {
  const { revision, name, image } = fields;
  if (typeof revision !== "string" || !isDesignRevision(revision)) {
    return refused(presetRequestInvalidResponse(write));
  }
  if (typeof image !== "string")
    return refused(presetRequestInvalidResponse(write));
  if (name !== undefined && name !== null && typeof name !== "string") {
    return refused(presetRequestInvalidResponse(write));
  }
  return {
    ok: true,
    body: {
      revision,
      name: name ?? undefined,
      imageType: fields.imageType,
      image,
      expectedContentRevision: fields.expectedContentRevision,
    },
  };
}

/**
 * The `content_revision` a preset update says its editor was built from: a positive safe integer, or `undefined` for
 * anything else (absent, a string, a fraction, zero, a negative). The update holds the preset to it, so a stale edit
 * is refused rather than overwriting what another administrator saved.
 */
export function expectedContentRevisionOf(
  body: PresetSaveBody,
): number | undefined {
  const { expectedContentRevision } = body;
  const isPositiveSafeInteger =
    typeof expectedContentRevision === "number" &&
    Number.isSafeInteger(expectedContentRevision) &&
    expectedContentRevision >= 1;
  return isPositiveSafeInteger ? expectedContentRevision : undefined;
}

/**
 * The name rule, strict base64 and the image check, in that order. Asked only after the stored design has been proved
 * the author's and found fit to keep, so a caller who is not its author learns nothing of these rules, and a design
 * that cannot be a preset is told so before its image is judged.
 */
export function checkPresetSubmission(
  organization: OrganizationId,
  body: PresetSaveBody,
): PresetSubmissionOutcome {
  const write = writesPresetSaveLine(organization);
  const name = judgedTypedName(body.name);
  if (name.kind === "refused") return refused(presetNameRefusedResponse(write));
  const checked = checkPresetImage(body);
  if (!checked.ok) return refused(presetImageRefusedResponse(write));
  return {
    ok: true,
    submission: {
      typedName: name.typedName,
      image: checked.image,
      imageType: checked.imageType,
    },
  };
}

/**
 * The image's own rules, apart from the name: strict base64, then the declared type, the size cap and the header's
 * capture size. Shared by a save and by a preset made from a kitchen, which has no name to judge. The caller builds the
 * refusal, so each can write down the event it belongs to.
 */
export function checkPresetImage({
  imageType,
  image,
}: {
  readonly imageType: unknown;
  readonly image: string;
}): PresetImageOutcome {
  const bytes = bytesOfStrictBase64(image);
  if (bytes === undefined) return { ok: false };
  const thumbnail = checkThumbnail(imageType, bytes);
  if (thumbnail.kind === "refused") return { ok: false };
  return { ok: true, image: bytes, imageType: thumbnail.type };
}

type TypedNameVerdict =
  | { readonly kind: "judged"; readonly typedName: string | undefined }
  | { readonly kind: "refused" };

const REFUSED_NAME: TypedNameVerdict = Object.freeze({ kind: "refused" });

/** NFC, trimmed, and nothing when that leaves nothing; then the rule the table and the listing apply, which is the
 *  domain's and not restated here. */
function judgedTypedName(name: string | null | undefined): TypedNameVerdict {
  if (name === undefined || name === null) return judged(undefined);
  if (name.length > LONGEST_NAME_TEXT_UNITS) return REFUSED_NAME;
  const normalised = name.normalize("NFC").trim();
  if (normalised === "") return judged(undefined);
  return isShowablePresetName(normalised) ? judged(normalised) : REFUSED_NAME;
}

function judged(typedName: string | undefined): TypedNameVerdict {
  return { kind: "judged", typedName };
}

/** The bytes of canonical base64 and of nothing else: `Buffer.from` skips what it cannot read, so the text is judged
 *  by its alphabet and by coming back as it went in. */
function bytesOfStrictBase64(text: string): Uint8Array | undefined {
  if (text.length % BASE64_CHARACTERS_PER_THREE_BYTES !== 0) return undefined;
  if (!STRICT_BASE64.test(text)) return undefined;
  const bytes = Buffer.from(text, "base64");
  return bytes.toString("base64") === text ? bytes : undefined;
}

function parseJson(text: string): unknown {
  try {
    return JSON.parse(text) as unknown;
  } catch {
    return undefined;
  }
}

function refused(response: NextResponse): {
  ok: false;
  response: NextResponse;
} {
  return { ok: false, response };
}
