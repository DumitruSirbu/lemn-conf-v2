"use client";

// Step 1's three shape rows (frame C1 of `docs/design/mockups/Camera - forme 3D.dc.html`). All three are drawn
// whatever the policy says: a row that is drawn but refused says the room is understood and not yet offered, where
// a hidden one would say it does not exist. Choosing a refused shape selects the row and *Continuă* then explains it.
//
// Nothing here asks whether a shape is buildable (`isShapeBuildable`, asked by the screen): this file draws the
// choice, reports it, and draws the refusal under it when told which shape is refused. Pointing at a row with a mouse
// reports a preview (`onPeek`) the picture beside the form shows without choosing it; a touch only chooses. The
// control in each row is a native radio, which carries the roving focus, arrow keys and checked state.
import type { CornerDirection, RoomShape } from "@lemnaria/configurator-domain";
import { useTranslations } from "next-intl";
import {
  useEffect,
  useRef,
  type PointerEvent as ReactPointerEvent,
  type RefObject,
} from "react";

import { SHAPE_REFUSAL_MESSAGE_KEY } from "./room-issue-model";
import {
  DECORATIVE_IMAGE_ALT,
  roomShapePicture,
  PICTURE_ASPECT_HEIGHT,
  PICTURE_ASPECT_WIDTH,
} from "./room-shape-pictures";
import styles from "./room.module.css";

export interface ShapePickerProps {
  readonly chosenShape: RoomShape;
  /** Which way an L's corner turns, so the L row's thumbnail shows the kitchen the customer has set up. */
  readonly cornerDirection: CornerDirection;
  /** The visible question that names this group, with no invented accessible name (ADR 0113). */
  readonly labelledBy: string;
  /** The refusal's id while the chosen row is refused; nothing otherwise. */
  readonly describedBy: string | undefined;
  readonly onChoose: (shape: RoomShape) => void;
  /** A row pointed at, or `undefined` once the pointer leaves the rows. */
  readonly onPeek: (shape: RoomShape | undefined) => void;
}

/** Keys written out in full so next-intl checks each one: a built key such as
 *  `` `room.shapes.${shape}.name` `` would defeat the generated declaration (ADR 0095 decision 1). */
export const SHAPE_COPY = {
  linear: {
    name: "room.shapes.linear.name",
    detail: "room.shapes.linear.detail",
    short: "room.shapes.linear.short",
  },
  L: {
    name: "room.shapes.L.name",
    detail: "room.shapes.L.detail",
    short: "room.shapes.L.short",
  },
  U: {
    name: "room.shapes.U.name",
    detail: "room.shapes.U.detail",
    short: "room.shapes.U.short",
  },
} as const satisfies Readonly<
  Record<
    RoomShape,
    { readonly name: string; readonly detail: string; readonly short: string }
  >
>;

const SHAPES_IN_FRAME_ORDER: readonly RoomShape[] = ["linear", "L", "U"];

const SHAPE_GROUP_NAME = "room-shape";

const HOVERING_POINTER_TYPE = "mouse";

export function ShapePicker({
  chosenShape,
  cornerDirection,
  labelledBy,
  describedBy,
  onChoose,
  onPeek,
}: ShapePickerProps) {
  const translate = useTranslations();
  const groupRef = useRef<HTMLDivElement>(null);
  useAdoptShapeChosenBeforeHydration(groupRef, onChoose);

  return (
    <div
      ref={groupRef}
      className={styles.shapes}
      role="radiogroup"
      aria-labelledby={labelledBy}
      aria-describedby={describedBy}
      data-testid="room-shapes"
      onPointerLeave={() => {
        onPeek(undefined);
      }}
    >
      {SHAPES_IN_FRAME_ORDER.map((shape) => (
        <label
          key={shape}
          className={styles.shapeCard}
          data-testid={`room-shape-card-${shape}`}
          onPointerEnter={(event) => {
            if (isHoveringPointer(event)) onPeek(shape);
          }}
        >
          <input
            type="radio"
            name={SHAPE_GROUP_NAME}
            value={shape}
            className={styles.shapeControl}
            checked={shape === chosenShape}
            data-testid={`room-shape-${shape}`}
            onChange={() => {
              onChoose(shape);
            }}
          />
          {/* Decorative: the row's own name and detail already say what the picture shows. */}
          <img
            className={styles.shapeThumbnail}
            src={roomShapePicture(shape, cornerDirection).thumbnailUrl}
            alt={DECORATIVE_IMAGE_ALT}
            width={PICTURE_ASPECT_WIDTH}
            height={PICTURE_ASPECT_HEIGHT}
            decoding="async"
          />
          <span className={styles.shapeText}>
            <span className={styles.shapeName}>
              {translate(SHAPE_COPY[shape].name)}
            </span>
            <span className={styles.shapeDetail}>
              {translate(SHAPE_COPY[shape].detail)}
            </span>
          </span>
          {/* The phone's tile names the shape in short (frame M0); the row above names it in full. Only one of
              the two is drawn at a width, so the radio's name is never said twice. */}
          <span className={styles.shapeShortName}>
            {translate(SHAPE_COPY[shape].short)}
          </span>
          <span className={styles.shapeRadio} aria-hidden="true" />
        </label>
      ))}
    </div>
  );
}

/**
 * Only a mouse previews. A finger's tap also enters the row, and iOS Safari treats a tap whose enter changed the page
 * as a hover: it swallows the click, so the row was never chosen. A phone chooses on tap and previews nothing.
 */
function isHoveringPointer(event: ReactPointerEvent): boolean {
  return event.pointerType === HOVERING_POINTER_TYPE;
}

/**
 * A row tapped before hydration is still the customer's choice. The server draws the default shape checked; an early
 * tap checks another DOM radio natively, and hydration takes that as its baseline, so the tap raises no `onChange`.
 * Once mounted, the checked radio is therefore reported once. Later runs report what is already chosen, which
 * `onChoose` treats as a no-op.
 */
function useAdoptShapeChosenBeforeHydration(
  groupRef: RefObject<HTMLElement | null>,
  onChoose: (shape: RoomShape) => void,
): void {
  const latestOnChoose = useRef(onChoose);
  useEffect(() => {
    latestOnChoose.current = onChoose;
  });
  // Once, on mount: afterwards React controls every radio, and the screen's handler is not stable across renders.
  useEffect(() => {
    const tappedShape = shapeCheckedIn(groupRef.current);
    if (tappedShape !== undefined) latestOnChoose.current(tappedShape);
  }, [groupRef]);
}

function shapeCheckedIn(group: HTMLElement | null): RoomShape | undefined {
  const checkedValue = group?.querySelector<HTMLInputElement>(
    "input[type=radio]:checked",
  )?.value;
  return SHAPES_IN_FRAME_ORDER.find((shape) => shape === checkedValue);
}

export interface ShapeRefusalProps {
  /** The sentence's id, which the rows are described by. */
  readonly id: string;
  /** The chosen shape when the policy does not build it; nothing otherwise. */
  readonly refusedShape: RoomShape | undefined;
}

/**
 * The refusal under the shape rows: the chosen shape cannot be offered, naming no internal reason (ADR 0120
 * decisions 3-4).
 *
 * Its own polite status region, not `one-c-status.tsx`'s, which sits below the fields. The region is drawn empty
 * while nothing is refused, so it is in the tree before its sentence arrives; the sentence is keyed by the refused
 * shape, so moving between refused rows is announced again.
 */
export function ShapeRefusal({ id, refusedShape }: ShapeRefusalProps) {
  const translate = useTranslations();

  return (
    <div
      className={styles.shapeRefusal}
      role="status"
      data-testid="room-shape-refusal-status"
    >
      {refusedShape === undefined ? null : (
        <p
          key={refusedShape}
          id={id}
          className={styles.reason}
          data-testid="room-shape-refusal"
        >
          {translate(SHAPE_REFUSAL_MESSAGE_KEY)}
        </p>
      )}
    </div>
  );
}
