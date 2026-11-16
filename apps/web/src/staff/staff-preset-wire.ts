// What the staff presets routes answer, as the browser reads it (M13 P-5, P-10, P-17). It lives outside `lib/server`
// because the client bundle may not import a server-only module: the routes build it and the staff screen reads it.
import type { PresetNameFacts } from "@lemnaria/configurator-domain";
import type {
  PresetShape,
  PresetStatus,
  PresetWalls,
} from "@lemnaria/persistence";

export const STAFF_PRESET_LIST_PATH = "/api/staff/presets";

/** The address of one preset's image for staff, served by `GET /api/staff/presets/{id}/image`: a hidden preset's too.
 *  Same-origin, so the page policy's `img-src 'self'` admits it. */
export function staffPresetImagePath(presetId: string): string {
  return `${STAFF_PRESET_LIST_PATH}/${presetId}/image`;
}

/** The address of a preset's image at one content revision: the revision in the query makes the browser fetch a replaced
 *  image instead of a cached one. */
export function staffPresetImageUrl(
  presetId: string,
  contentRevision: number,
): string {
  return `${staffPresetImagePath(presetId)}?v=${String(contentRevision)}`;
}

/**
 * One live preset, published or hidden, as the staff screen is told of it. It carries what a card needs to name an
 * unnamed preset and to show its meta line (the shape and the walls are the room's columns, never a customer's data)
 * and nothing of the stored document or the image bytes: the image is fetched from `imageUrl`.
 */
export interface StaffPresetWire {
  readonly id: string;
  /** The `#n` the card shows: the preset's place among every live preset in Step 1's order, from 1 with no gap. */
  readonly position: number;
  readonly status: PresetStatus;
  readonly shape: PresetShape;
  readonly walls: PresetWalls;
  /** The one name the administrator typed and Step 1 would show; absent means the screen shows the generated name. */
  readonly typedName?: string;
  /** What the generated name is made of, the same facts, and so the same sentence, as Step 1's. `finish` is absent for
   *  a preset saved before `0032`, one whose material declares none, and one whose stored finish is not a finish. */
  readonly nameFacts: PresetNameFacts;
  readonly imageUrl: string;
}

export interface StaffPresetListWire {
  readonly presets: readonly StaffPresetWire[];
}

/** The body of `POST /api/staff/presets/{id}/visibility`: `hidden` takes the preset off Step 1, `published` puts it back. */
export interface StaffPresetVisibilityRequestWire {
  readonly status: PresetStatus;
}

/** `200` of a visibility write: the status the preset has now, whether this request changed it or it already had it. */
export interface StaffPresetVisibilityWire {
  readonly id: string;
  readonly status: PresetStatus;
}

/** The body of `POST /api/staff/presets/{id}/position`: the new `#n`, and every live preset's id in the order shown. */
export interface StaffPresetMoveRequestWire {
  readonly toPosition: number;
  readonly expectedOrder: readonly string[];
}

/** The body of `POST /api/staff/presets/{id}/delete`: every live preset's id in the order shown, the target too. */
export interface StaffPresetDeleteRequestWire {
  readonly expectedOrder: readonly string[];
}

/** `200` of a move: every live preset's id in the order now, moved or already there. `200` of a delete: the ids left. */
export interface StaffPresetOrderWire {
  readonly order: readonly string[];
}

/** `200` of `POST /api/staff/presets/{id}/working-copy`: the design the server minted and bound. The cookies travel in
 *  `Set-Cookie` only. */
export interface StaffPresetWorkingCopyWire {
  readonly id: string;
}

/** The `status` word of the `404` of a write: the preset is not a live one. */
export const PRESET_NOT_FOUND_STATUS = "not-found";

/** The `status` word of the `409` of a move or a delete. */
export const ORDER_CHANGED_STATUS = "order-changed";

/** `409` of a move or a delete: the live order is not the one the request carried. Nothing was written. */
export interface StaffPresetOrderChangedWire {
  readonly status: typeof ORDER_CHANGED_STATUS;
}

/** Every body the staff preset write routes answer with, whatever the status. */
export type StaffPresetWriteWire =
  | StaffPresetVisibilityWire
  | StaffPresetOrderWire
  | StaffPresetOrderChangedWire;
