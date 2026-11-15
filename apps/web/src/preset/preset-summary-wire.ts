// What `GET /api/presets` answers, as the browser reads it (ADR 0112 Amendment A decision 5). It lives outside `lib/server` because
// the client bundle may not import a server-only module; the route builds it and Step 1 reads it.
import type { Design, PresetNameFacts } from "@lemnaria/configurator-domain";
import type { PresetShape, PresetWalls } from "@lemnaria/persistence";

export const PRESET_LIST_PATH = "/api/presets";

/** The address of one preset's image, served by `GET /api/presets/{id}/image`. Same-origin, so the page policy's
 *  `img-src 'self'` admits it. */
export function presetImagePath(presetId: string): string {
  return `${PRESET_LIST_PATH}/${presetId}/image`;
}

const REVISION_QUERY_PREFIX = "?v=";

/** The widest a `content_revision` (`integer`) is: a version beyond it is no revision the table holds. */
const MAX_CONTENT_REVISION = 2_147_483_647;

/** Digits of a revision with no sign, no leading zero and no more digits than the widest has. */
const REVISION_DIGITS = new RegExp(
  `^[1-9]\\d{0,${String(String(MAX_CONTENT_REVISION).length - 1)}}$`,
);

/** The address of one preset's image at one revision of its content: `presetImagePath` and `?v={contentRevision}`. A
 *  listing and its images are cached for up to a minute, so an image that kept its address through an edit could be
 *  served beside a listing that describes the new content. */
export function versionedPresetImagePath(
  presetId: string,
  contentRevision: number,
): string {
  return `${presetImagePath(presetId)}${REVISION_QUERY_PREFIX}${String(contentRevision)}`;
}

/** The revision a received `imageUrl` names for `presetId`, or `undefined` when it is not exactly
 *  `versionedPresetImagePath(presetId, n)` for a whole `n` from 1: an address the server did not make for this preset
 *  is never followed, the client builds its own from the id. */
export function presetImageRevisionOf(
  imageUrl: unknown,
  presetId: string,
): number | undefined {
  const prefix = `${presetImagePath(presetId)}${REVISION_QUERY_PREFIX}`;
  if (typeof imageUrl !== "string" || !imageUrl.startsWith(prefix)) {
    return undefined;
  }
  const digits = imageUrl.slice(prefix.length);
  if (!REVISION_DIGITS.test(digits)) return undefined;
  const revision = Number(digits);
  return revision <= MAX_CONTENT_REVISION ? revision : undefined;
}

/**
 * One published preset as Step 1 is told of it. It carries the snapshot, because the room exists only in the browser
 * and the evaluation runs there, in the generation lease. It carries no status and no design id (a
 * preset has none), and its `design.presetId` is always `null`: the copy a customer makes names this preset itself.
 * `design.createdAt` and `design.updatedAt` are the owner's draft's, kept because the schema requires them.
 */
export interface PresetSummary {
  readonly id: string;
  readonly shape: PresetShape;
  readonly walls: PresetWalls;
  readonly heightMm: number;
  /** The one name the owner typed, shown verbatim; absent means the app renders the generated name from `nameFacts`. */
  readonly typedName?: string;
  readonly nameFacts: PresetNameFacts;
  readonly imageUrl: string;
  readonly design: Design;
}

export interface PresetListResponse {
  readonly presets: readonly PresetSummary[];
}
