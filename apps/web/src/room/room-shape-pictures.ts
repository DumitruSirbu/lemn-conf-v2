// The illustrative kitchens Step 1 shows beside the form (frame C1 of `docs/design/mockups/Camera - forme 3D.dc.html`):
// one picture per shape and, for an L, per corner side. They are renders, not the room at scale — the scene at scale
// is the editor's — so nothing here reads a length.
import type { CornerDirection, RoomShape } from "@lemnaria/configurator-domain";

import type { RoomWallId } from "./wall-marks";

type PictureName = "linear" | "l-left" | "l-right" | "u";

const PICTURE_DIRECTORY = "/room-shapes";

/** Where each wall's pin sits on its picture, in percent of the picture's width and height (the frame's own table). */
export interface PinPosition {
  readonly leftPct: number;
  readonly topPct: number;
}

type PinPositions = Readonly<Partial<Record<RoomWallId, PinPosition>>>;

const PIN_POSITIONS: Readonly<Record<PictureName, PinPositions>> = {
  linear: { A: { leftPct: 57.7, topPct: 47.5 } },
  "l-left": {
    A: { leftPct: 61.6, topPct: 42.6 },
    B: { leftPct: 35.2, topPct: 44 },
  },
  "l-right": {
    A: { leftPct: 38.4, topPct: 42.6 },
    B: { leftPct: 64.8, topPct: 44 },
  },
  u: {
    A: { leftPct: 52, topPct: 40.4 },
    B: { leftPct: 33.5, topPct: 50.9 },
    C: { leftPct: 68.6, topPct: 54 },
  },
};

/** The pictures and their thumbnails share one aspect ratio, 16 : 11. The `<img>` sizes carry the ratio only, so the
 *  layout is reserved before the file arrives; the files themselves are drawn at twice their largest size, to stay
 *  sharp on high-density screens. */
export const PICTURE_ASPECT_WIDTH = 16;
export const PICTURE_ASPECT_HEIGHT = 11;

/** A thumbnail beside its own name is decorative: an empty alternative text keeps it out of the accessible name. */
export const DECORATIVE_IMAGE_ALT = "";

export interface RoomShapePicture {
  readonly fullUrl: string;
  readonly thumbnailUrl: string;
  readonly pins: PinPositions;
}

export function roomShapePicture(
  shape: RoomShape,
  direction: CornerDirection,
): RoomShapePicture {
  const name = pictureNameOf(shape, direction);
  return {
    fullUrl: `${PICTURE_DIRECTORY}/${name}.webp`,
    thumbnailUrl: `${PICTURE_DIRECTORY}/${name}-thumb.webp`,
    pins: PIN_POSITIONS[name],
  };
}

/** A `Record` over `RoomShape`, so a shape the domain adds is a compile error here rather than a missing picture.
 *  Only a shape that carries a corner direction has a different picture per side. */
const PICTURE_NAME: Readonly<
  Record<RoomShape, Readonly<Record<CornerDirection, PictureName>>>
> = {
  linear: { left: "linear", right: "linear" },
  L: { left: "l-left", right: "l-right" },
  U: { left: "u", right: "u" },
};

function pictureNameOf(
  shape: RoomShape,
  direction: CornerDirection,
): PictureName {
  return PICTURE_NAME[shape][direction];
}
