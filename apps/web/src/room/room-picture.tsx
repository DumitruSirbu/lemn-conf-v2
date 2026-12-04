"use client";

// The picture beside Step 1's form (frame C1, `docs/design/mockups/Camera - forme 3D.dc.html`): an illustrative
// kitchen of the chosen shape, or of the one the pointer rests on, which is a preview and chooses nothing. On the
// chosen shape each wall carries a pin with its letter and length; a pin is a shortcut to its field, so pressing it
// moves focus there. A pin is red while its field is (`flaggedWalls`), so the picture never contradicts the form.
// Composition (1F) shows the same picture for the room just composed, its pins read-only (`ComposedRoomPicture`).
import type { RoomShape } from "@lemnaria/configurator-domain";
import { useTranslations } from "next-intl";
import type { CSSProperties, ReactNode } from "react";

import type { RoomWallId } from "./wall-marks";
import type { RoomDraft, RoomLengthField } from "./room-draft";
import {
  PICTURE_ASPECT_HEIGHT,
  PICTURE_ASPECT_WIDTH,
  type PinPosition,
  type RoomShapePicture,
  roomShapePicture,
} from "./room-shape-pictures";
import { SHAPE_COPY } from "./shape-picker";
import styles from "./room.module.css";

export interface RoomPictureProps {
  readonly draft: RoomDraft;
  /** The shape the pointer rests on, shown in place of the chosen one; `undefined` shows the chosen one. */
  readonly previewedShape: RoomShape | undefined;
  /** The walls whose fields are red at this moment. */
  readonly flaggedWalls: ReadonlySet<RoomWallId>;
  /** The id of the input a field is typed into, so a pin can move focus to it. */
  readonly fieldIdOf: (field: RoomLengthField) => string;
}

const FIELD_OF_WALL = {
  A: "wallA",
  B: "wallB",
  C: "wallC",
} as const satisfies Readonly<Record<RoomWallId, RoomLengthField>>;

export function RoomPicture({
  draft,
  previewedShape,
  flaggedWalls,
  fieldIdOf,
}: RoomPictureProps) {
  const translate = useTranslations();
  const shownShape = previewedShape ?? draft.shape;
  const isPreview = shownShape !== draft.shape;
  const picture = roomShapePicture(shownShape, draft.cornerDirection);
  const shapeName = translate(SHAPE_COPY[shownShape].name);

  return (
    <PicturePanel
      testId="room-picture"
      picture={picture}
      shapeName={shapeName}
      caption={translate(
        isPreview ? "room.picture.preview" : "room.picture.chosen",
        { shape: shapeName },
      )}
    >
      {isPreview
        ? null
        : wallsOnPicture(picture.pins).map((wall) => (
            <WallPin
              key={wall}
              wall={wall}
              millimetres={draft.lengths[FIELD_OF_WALL[wall]].millimetres}
              position={picture.pins[wall]}
              isFlagged={flaggedWalls.has(wall)}
              onPress={() => {
                document
                  .getElementById(fieldIdOf(FIELD_OF_WALL[wall]))
                  ?.focus();
              }}
            />
          ))}
    </PicturePanel>
  );
}

/** The picture of a room already composed: every pin carries its length, and none is a control, since there is
 *  no field on that screen to move to. */
export function ComposedRoomPicture({ draft }: { readonly draft: RoomDraft }) {
  const translate = useTranslations();
  const picture = roomShapePicture(draft.shape, draft.cornerDirection);
  const shapeName = translate(SHAPE_COPY[draft.shape].name);

  return (
    <PicturePanel
      testId="room-composed-picture"
      picture={picture}
      shapeName={shapeName}
      caption={translate("room.picture.chosen", { shape: shapeName })}
    >
      {wallsOnPicture(picture.pins).map((wall) => (
        <span
          key={wall}
          className={styles.wallPin}
          style={pinPlacement(picture.pins[wall])}
          data-testid={`room-composed-pin-${wall}`}
        >
          <WallPinChip
            wall={wall}
            millimetres={draft.lengths[FIELD_OF_WALL[wall]].millimetres}
          />
        </span>
      ))}
    </PicturePanel>
  );
}

interface PicturePanelProps {
  readonly testId: string;
  readonly picture: RoomShapePicture;
  readonly shapeName: string;
  readonly caption: string;
  readonly children: ReactNode;
}

function PicturePanel({
  testId,
  picture,
  shapeName,
  caption,
  children,
}: PicturePanelProps) {
  const translate = useTranslations();

  return (
    <div className={styles.picturePanel} data-testid={testId}>
      <div className={styles.pictureFrame}>
        <img
          className={styles.picture}
          src={picture.fullUrl}
          alt={translate("room.picture.alt", { shape: shapeName })}
          width={PICTURE_ASPECT_WIDTH}
          height={PICTURE_ASPECT_HEIGHT}
          decoding="async"
          data-testid="room-picture-image"
        />
        {children}
      </div>
      <span
        className={styles.pictureCaption}
        data-testid="room-picture-caption"
      >
        {caption}
      </span>
      <span className={styles.pictureFootnote}>
        {translate("room.picture.footnote")}
      </span>
    </div>
  );
}

function wallsOnPicture(
  pins: ReturnType<typeof roomShapePicture>["pins"],
): readonly RoomWallId[] {
  return (Object.keys(FIELD_OF_WALL) as RoomWallId[]).filter(
    (wall) => pins[wall] !== undefined,
  );
}

interface WallPinProps {
  readonly wall: RoomWallId;
  readonly millimetres: number | undefined;
  readonly position: PinPosition | undefined;
  readonly isFlagged: boolean;
  readonly onPress: () => void;
}

function WallPin({
  wall,
  millimetres,
  position,
  isFlagged,
  onPress,
}: WallPinProps) {
  const translate = useTranslations();
  if (position === undefined) return null;

  return (
    <button
      type="button"
      className={styles.wallPin}
      style={pinPlacement(position)}
      data-flagged={isFlagged}
      data-testid={`room-picture-pin-${wall}`}
      aria-label={
        millimetres === undefined
          ? translate("room.picture.pinLabelEmpty", { wall })
          : translate("room.picture.pinLabelFilled", { wall, millimetres })
      }
      onClick={onPress}
    >
      {/* The button is the 44 px target (ADR 0104 decision 5); the chip inside it is the frame's smaller pin. */}
      <WallPinChip wall={wall} millimetres={millimetres} />
    </button>
  );
}

function WallPinChip({
  wall,
  millimetres,
}: {
  readonly wall: RoomWallId;
  readonly millimetres: number | undefined;
}) {
  const translate = useTranslations();

  return (
    <span className={styles.wallPinChip}>
      <span className={styles.wallPinLetter} aria-hidden="true">
        {wall}
      </span>
      <span
        className={styles.wallPinValue}
        data-filled={millimetres !== undefined}
      >
        {millimetres === undefined
          ? translate("room.picture.pinEmpty")
          : translate("room.picture.pinValue", { millimetres })}
      </span>
    </span>
  );
}

function pinPlacement(position: PinPosition | undefined): CSSProperties {
  if (position === undefined) return {};
  return {
    left: `${String(position.leftPct)}%`,
    top: `${String(position.topPct)}%`,
  };
}
