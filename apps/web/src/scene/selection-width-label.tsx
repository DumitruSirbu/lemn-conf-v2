"use client";

import {
  getWallTransform,
  toMillimetres,
  type DesignWall,
  type Frame,
  type PlacementRecord,
  type VoidRecord,
} from "@lemnaria/configurator-domain";
import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type CSSProperties,
  type RefObject,
} from "react";

import { useContent } from "@/i18n/use-content";
import type { Selection } from "@/store/apply-command-result";
import { useConfiguratorStore } from "@/store/configurator-store";

import {
  useSceneProjection,
  type CanvasPoint,
  type ProjectRoomPoint,
} from "./scene-projection-registry";
import styles from "./selection-width-label.module.css";

const MM_PER_M = 1000;

/** Chrome that can draw over the canvas, by its marker. `true` draws itself; `children` is a stack whose own box spans
 *  the width only (its height follows its content), so what draws is each child. */
const OVERLAY_SELECTOR =
  '[data-over-scene="true"], [data-over-scene="children"] > *';
/** The stacks themselves: watched for a child that appears, never measured. */
const STACK_SELECTOR = '[data-over-scene="children"]';
/** The box holding the scene's cell and its siblings: the editor panel is the phone's sheet over it, so it lies beside
 *  the cell, not in it. Overlays are looked up in here and nowhere else. */
const SCENE_STAGE_SELECTOR = "[data-scene-stage]";
/** Attributes that move or show an overlay without resizing it. */
const OVERLAY_MOVING_ATTRIBUTES = [
  "class",
  "style",
  "hidden",
  "data-sheet",
  "data-below-badge",
  "data-over-scene",
];
/** The gap kept between the pill's end and the line's end, each side, for the line to read as a line. */
const LINE_CLEARANCE_PX = 8;
/**
 * The selected cabinet's or empty space's width, under it: a dimension line across the foot of its front with a pill on
 * the line (frame H). DOM over the canvas, on both shells, shown exactly when the selection is drawn: it reads the same
 * selection and the same record the stage draws the marks from, so a selection the stage clears (a cut-away run
 * included) takes the label with it. It states what the record holds now, so a move or an extension changes it with no
 * new selection, and it is blind to a handle's hover: the handle's own tag predicts, this one never does.
 *
 * Whole or gone: the pill must lie wholly inside the canvas, and neither the pill nor the part of the line inside the
 * canvas may meet chrome that draws over it. The line alone may run past the canvas's edge, where it is clipped.
 *
 * It takes no pointer events and is `aria-hidden`: the panel already says the width, and a drag that starts here
 * orbits.
 */
export function SelectionWidthLabel() {
  const label = useSelectedWidthLabel();
  if (!label) return null;
  return <WidthLabelLayer anchors={label.anchors} text={label.text} />;
}

interface SelectedWidthLabel {
  readonly anchors: WidthLabelAnchors;
  readonly text: string;
}

function useSelectedWidthLabel(): SelectedWidthLabel | undefined {
  const content = useContent();
  const project = useSceneProjection((state) => state.project);
  // Not read in the body: a changed revision is what makes the memo below take a fresh projection, because `project`
  // is one function for the life of a stage.
  const viewRevision = useSceneProjection((state) => state.viewRevision);
  const records = useConfiguratorStore((state) => state.records);
  const voids = useConfiguratorStore((state) => state.voids);
  const roomWidthMm = useConfiguratorStore(
    (state) => state.design.room.widthMm,
  );
  const selection = useConfiguratorStore((state) => state.selection);

  return useMemo(() => {
    if (!project || !selection) return undefined;
    const selected = findSelectedWidth(selection, records, voids);
    if (!selected) return undefined;
    const anchors = layoutWidthLabel({
      wall: selected.wall,
      frame: selected.frame,
      roomWidthM: roomWidthMm / MM_PER_M,
      project,
    });
    if (!anchors) return undefined;
    return { anchors, text: content.panel.widthValue(selected.widthMm) };
  }, [project, viewRevision, selection, records, voids, roomWidthMm, content]);
}

interface SelectedWidth {
  readonly wall: DesignWall;
  readonly frame: Frame;
  readonly widthMm: number;
}

/** The record the stage draws the selection from: a body's frame and `widthMm`, or an empty space's own box, whose
 *  width the document keeps only in metres. `undefined` while the store holds no such record. */
function findSelectedWidth(
  selection: NonNullable<Selection>,
  records: readonly PlacementRecord[],
  voids: readonly VoidRecord[],
): SelectedWidth | undefined {
  if (selection.kind === "placement") {
    const body = records.find((held) => held.id === selection.id);
    return (
      body && { wall: body.wall, frame: body.frame, widthMm: body.widthMm }
    );
  }
  const opening = voids.find((held) => held.id === selection.id);
  return (
    opening && {
      wall: opening.wall,
      frame: opening,
      widthMm: toMillimetres(opening.w),
    }
  );
}

export interface WidthLabelInput {
  readonly wall: DesignWall;
  /** A placement record's `frame`, or the void record itself, which carries the same fields. */
  readonly frame: Frame;
  readonly roomWidthM: number;
  readonly project: ProjectRoomPoint;
}

/** Where the foot of the selected front stands on the canvas: the middle the pill is centred on and the two ends the
 *  line joins, in canvas pixels. */
export interface WidthLabelAnchors {
  readonly centre: CanvasPoint;
  readonly lowerEnd: CanvasPoint;
  readonly higherEnd: CanvasPoint;
}

/**
 * Pure: the camera and the room arrive as `project`. The anchors are the frame's front-bottom edge on its front plane
 * (DEVELOPMENT-SPEC §3.1: the frame, never a mesh), the plane the corner marks stand on, so the label and the marks
 * agree. Nothing when the middle is off the canvas.
 */
export function layoutWidthLabel(
  input: WidthLabelInput,
): WidthLabelAnchors | undefined {
  const { wall, frame, roomWidthM, project } = input;
  const at = (alongOffsetM: number) =>
    project(frontFootPoint({ wall, frame, roomWidthM, alongOffsetM }));
  const centre = at(0);
  if (!centre.isOnCanvas) return undefined;
  return {
    centre,
    lowerEnd: at(-frame.w / 2),
    higherEnd: at(frame.w / 2),
  };
}

interface FootPointInput {
  readonly wall: DesignWall;
  readonly frame: Frame;
  readonly roomWidthM: number;
  readonly alongOffsetM: number;
}

/** The point `alongOffsetM` from a frame's centre along its wall, on its front plane at its floor (`y0`). The wall's
 *  own tangent and front normal give the directions, so +along is right on every wall, as `selection-handles.tsx`'s
 *  `frontPlanePoint` does for mid-height. */
function frontFootPoint({
  wall,
  frame,
  roomWidthM,
  alongOffsetM,
}: FootPointInput) {
  const { tangent, frontNormal } = getWallTransform(wall, roomWidthM);
  return {
    x: frame.x + tangent.x * alongOffsetM + frontNormal.x * (frame.d / 2),
    y: frame.y0,
    z: frame.z + tangent.z * alongOffsetM + frontNormal.z * (frame.d / 2),
  };
}

interface WidthLabelLayerProps {
  readonly anchors: WidthLabelAnchors;
  readonly text: string;
}

function WidthLabelLayer({ anchors, text }: WidthLabelLayerProps) {
  const layerRef = useRef<HTMLDivElement>(null);
  const lineRef = useRef<HTMLSpanElement>(null);
  const pillRef = useRef<HTMLSpanElement>(null);
  const { isClear, isLineShown } = useLabelFit(
    { layerRef, lineRef, pillRef },
    lineLengthOf(anchors),
  );
  return (
    <div
      ref={layerRef}
      className={styles.layer}
      aria-hidden="true"
      data-testid="selection-width-layer"
      data-clear={String(isClear)}
    >
      {isLineShown && (
        <span
          ref={lineRef}
          className={styles.dimension}
          style={dimensionLineStyle(anchors)}
          data-testid="selection-width-line"
        >
          <span className={styles.tick} data-end="lower" />
          <span className={styles.tick} data-end="higher" />
        </span>
      )}
      <span
        ref={pillRef}
        className={styles.pill}
        style={positionOf(anchors.centre)}
        data-testid="selection-width-label"
      >
        {text}
      </span>
    </div>
  );
}

interface LabelElementRefs {
  readonly layerRef: RefObject<HTMLElement | null>;
  readonly lineRef: RefObject<HTMLElement | null>;
  readonly pillRef: RefObject<HTMLElement | null>;
}

interface LabelElements {
  readonly layer: HTMLElement;
  /** `null` while the line is not drawn: a hidden line meets nothing. */
  readonly line: HTMLElement | null;
  readonly pill: HTMLElement;
}

interface LabelFit {
  readonly isClear: boolean;
  readonly isLineShown: boolean;
}

/**
 * Whether the label may be drawn, and whether its line may. Pill: wholly inside the canvas (the layer's own box), and
 * neither it nor the part of the line inside the canvas meets an overlay; chrome beside the canvas never counts. A
 * label cut by the canvas's edge or covered by chrome is hidden whole: a pill cut in half reads as a different number.
 * Line: drawn only when it runs past the pill by `LINE_CLEARANCE_PX` each side.
 *
 * Per commit only the layer, the pill and the line are measured (an orbit commits every frame); the overlays are a list
 * the observers refresh: a resize of the canvas or an overlay, and a mount or move inside the scene's stage.
 */
function useLabelFit(
  { layerRef, lineRef, pillRef }: LabelElementRefs,
  lineLengthPx: number,
): LabelFit {
  const overlaysRef = useRef<readonly Element[]>([]);
  const lineLengthRef = useRef(lineLengthPx);
  const [watched, setWatched] = useState<readonly Element[]>([]);
  const [isClear, setClear] = useState(true);
  const [isLineShown, setLineShown] = useState(true);

  const measure = useCallback(() => {
    const layer = layerRef.current;
    const pill = pillRef.current;
    if (!layer || !pill) return;
    const doesLineFit = isLineLongerThanPill({
      lineLengthPx: lineLengthRef.current,
      pillWidthPx: pill.getBoundingClientRect().width,
    });
    setLineShown(doesLineFit);
    const line = doesLineFit ? lineRef.current : null;
    setClear(isClearOfChrome({ layer, line, pill }, overlaysRef.current));
  }, [layerRef, lineRef, pillRef]);

  const refreshOverlays = useCallback(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const stage = sceneStageOf(layer);
    const overlays = Array.from(stage.querySelectorAll(OVERLAY_SELECTOR));
    const stacks = Array.from(stage.querySelectorAll(STACK_SELECTOR));
    const found = [...overlays, ...stacks];
    overlaysRef.current = overlays;
    setWatched((held) => (hasSameMembers(held, found) ? held : found));
    measure();
  }, [layerRef, measure]);

  useLayoutEffect(refreshOverlays, [refreshOverlays]);
  useLayoutEffect(() => {
    lineLengthRef.current = lineLengthPx;
    measure();
  });
  useEffect(
    () => observeSizes({ layerRef, pillRef, watched }, refreshOverlays),
    [layerRef, pillRef, watched, refreshOverlays],
  );
  useEffect(
    () => observeMounts(layerRef, refreshOverlays),
    [layerRef, refreshOverlays],
  );
  return { isClear, isLineShown };
}

function sceneStageOf(layer: HTMLElement): Element {
  const stage = layer.closest(SCENE_STAGE_SELECTOR);
  if (!stage) {
    throw new Error(
      `The width label stands outside any ${SCENE_STAGE_SELECTOR}, so it cannot find the chrome over the scene.`,
    );
  }
  return stage;
}

interface SizeWatch {
  readonly layerRef: RefObject<HTMLElement | null>;
  readonly pillRef: RefObject<HTMLElement | null>;
  readonly watched: readonly Element[];
}

/** Calls `onChange` when the canvas, the pill or a watched overlay changes size. Returns the way to stop. */
function observeSizes(
  { layerRef, pillRef, watched }: SizeWatch,
  onChange: () => void,
): (() => void) | undefined {
  const layer = layerRef.current;
  if (!layer) return undefined;
  const observer = new ResizeObserver(onChange);
  observer.observe(layer);
  if (pillRef.current) observer.observe(pillRef.current);
  watched.forEach((element) => {
    observer.observe(element);
  });
  return () => {
    observer.disconnect();
  };
}

/** Calls `onChange` when something mounts, leaves or moves in the scene's stage outside the label itself, whose own
 *  line and pill are rewritten on every orbit commit. Returns the way to stop. */
function observeMounts(
  layerRef: RefObject<HTMLElement | null>,
  onChange: () => void,
): (() => void) | undefined {
  const layer = layerRef.current;
  if (!layer) return undefined;
  const observer = new MutationObserver((records) => {
    if (records.some((record) => isOverlayChange(record, layer))) onChange();
  });
  observer.observe(sceneStageOf(layer), {
    childList: true,
    subtree: true,
    attributes: true,
    attributeFilter: OVERLAY_MOVING_ATTRIBUTES,
  });
  return () => {
    observer.disconnect();
  };
}

function isOverlayChange(record: MutationRecord, layer: Element): boolean {
  if (layer.contains(record.target)) return false;
  if (record.type === "childList") return true;
  const target = record.target as Element;
  return (
    record.attributeName === "data-over-scene" ||
    target.matches(OVERLAY_SELECTOR) ||
    target.matches(STACK_SELECTOR)
  );
}

function hasSameMembers(
  held: readonly Element[],
  found: readonly Element[],
): boolean {
  return (
    held.length === found.length &&
    held.every((element, index) => element === found[index])
  );
}

interface Box {
  readonly left: number;
  readonly right: number;
  readonly top: number;
  readonly bottom: number;
}

function isClearOfChrome(
  { layer, line, pill }: LabelElements,
  overlays: readonly Element[],
): boolean {
  const canvas = boxOf(layer);
  const pillBox = boxOf(pill);
  if (!isInside(pillBox, canvas)) return false;
  const drawn = [pillBox, line && overlapOf(boxOf(line), canvas)].filter(
    isDrawn,
  );
  const chrome = overlays.map(boxOf).filter(hasArea);
  return !drawn.some((part) => chrome.some((over) => boxesOverlap(part, over)));
}

function boxOf(element: Element): Box {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  return { left, right, top, bottom };
}

/** Whole inside, an edge laid on the canvas's edge included. */
function isInside(part: Box, canvas: Box): boolean {
  return (
    part.left >= canvas.left &&
    part.right <= canvas.right &&
    part.top >= canvas.top &&
    part.bottom <= canvas.bottom
  );
}

/** The shared box, or an empty one when the two do not meet. */
function overlapOf(first: Box, second: Box): Box {
  return {
    left: Math.max(first.left, second.left),
    right: Math.min(first.right, second.right),
    top: Math.max(first.top, second.top),
    bottom: Math.min(first.bottom, second.bottom),
  };
}

function isDrawn(box: Box | null): box is Box {
  return box !== null && hasArea(box);
}

/** A hidden overlay (`display: none`) or an empty stack reads as a zero box, which draws nothing. */
function hasArea(box: Box): boolean {
  return box.right > box.left && box.bottom > box.top;
}

/** Edges that only touch do not meet. */
function boxesOverlap(first: Box, second: Box): boolean {
  return hasArea(overlapOf(first, second));
}

/** The line's drawn length: the projected ends joined as they land. */
function lineLengthOf({ lowerEnd, higherEnd }: WidthLabelAnchors): number {
  return Math.hypot(higherEnd.xPx - lowerEnd.xPx, higherEnd.yPx - lowerEnd.yPx);
}

interface LineAgainstPill {
  readonly lineLengthPx: number;
  readonly pillWidthPx: number;
}

/** A line that does not run past the pill by the clearance on both sides hides behind it, and only its two ticks poke
 *  out of the pill's corners: the pill then stands alone. */
export function isLineLongerThanPill({
  lineLengthPx,
  pillWidthPx,
}: LineAgainstPill): boolean {
  return lineLengthPx > pillWidthPx + 2 * LINE_CLEARANCE_PX;
}

/** The line's middle, its length and its turn: the projected ends, joined as they land (a wall seen at an angle slants
 *  it). The turn is a custom property because the stylesheet owns the drop, which the transform also carries. */
function dimensionLineStyle(anchors: WidthLabelAnchors): CSSProperties {
  const { lowerEnd, higherEnd } = anchors;
  const runPx = higherEnd.xPx - lowerEnd.xPx;
  const risePx = higherEnd.yPx - lowerEnd.yPx;
  return {
    ...positionOf({
      xPx: (lowerEnd.xPx + higherEnd.xPx) / 2,
      yPx: (lowerEnd.yPx + higherEnd.yPx) / 2,
    }),
    width: `${String(lineLengthOf(anchors))}px`,
    "--line-angle": `${String((Math.atan2(risePx, runPx) * 180) / Math.PI)}deg`,
  } as CSSProperties;
}

function positionOf(point: {
  readonly xPx: number;
  readonly yPx: number;
}): CSSProperties {
  return { left: `${String(point.xPx)}px`, top: `${String(point.yPx)}px` };
}
