"use client";

import {
  getWallTransform,
  type Frame,
  type MoveSide,
  type PlacementRecord,
  type VoidRecord,
} from "@lemnaria/configurator-domain";
import {
  useEffect,
  useMemo,
  useState,
  type CSSProperties,
  type SyntheticEvent,
} from "react";

import { applyPositionAction } from "@/panel/position-actions";
import { useContent } from "@/i18n/use-content";
import type {
  PanelView,
  PositionOutcome,
  PositionExtendButton,
  PositionMoveButton,
  PositionSection,
} from "@/panel/panel-model";
import {
  useConfiguratorStore,
  type PositionAction,
} from "@/store/configurator-store";
import { describeEditability } from "@/store/editability";

import {
  boxAround,
  clearOfCovers,
  type HalfExtents,
  type HandleClearance,
} from "./handle-clearance";
import { useHandleClearance } from "./handle-clearance-region";
import {
  clearPositionOutline,
  clearPositionPreview,
  showPositionPreview,
} from "./position-outline";
import {
  useSceneProjection,
  type CanvasPoint,
  type ProjectRoomPoint,
  type RoomPoint,
} from "./scene-projection-registry";
import styles from "./selection-handles.module.css";

/**
 * The *Poziție* actions where the cabinet stands (DEVELOPMENT-SPEC §9, ADR 0191): ‹ and › on the selected frame's two
 * along-wall edges, and *+N* in the gap an *Extinde* offer spends. DOM over the canvas, at a fixed 44 px target that
 * is never scaled with distance, on the desktop shell only (the stylesheet hides the layer below 900 px, where the
 * panel's row is the control).
 *
 * **There is no second answer here.** Every handle reads the panel's own `PositionSection`, so what is enabled, and the
 * sentence a refusal gives, are the row's and cannot differ from it. **There is no side mapping here either**: a
 * handle is bound to the domain side of the edge it stands on, and only its glyph depends on the camera.
 */
export function SelectionHandles({ view }: { readonly view: PanelView }) {
  const isReadOnly = useIsReadOnly();
  const section = isReadOnly ? undefined : positionSectionOf(view);
  const layout = useHandleLayout(section);
  const selectedId = useConfiguratorStore((state) =>
    state.selection?.kind === "placement" ? state.selection.id : undefined,
  );
  useClearOutlineWhenGone(selectedId);

  if (!section || layout.length === 0) return null;
  return (
    <div className={styles.layer} data-testid="canvas-handles">
      {layout.map((handle) =>
        handle.kind === "move" ? (
          <MoveHandle key={`move-${handle.side}`} handle={handle} />
        ) : (
          <ExtendHandle key={`extend-${handle.side}`} handle={handle} />
        ),
      )}
    </div>
  );
}

/** Where this browser may not edit, the canvas draws no handle at all: the panel's row still shows the disabled
 *  controls with their reason, and the scene is left to be looked at. The one editability answer the panel reads. */
function useIsReadOnly(): boolean {
  const content = useContent();
  const canWrite = useConfiguratorStore((state) => state.canWrite);
  const saveStatus = useConfiguratorStore((state) => state.saveStatus);
  return describeEditability({ canWrite, saveStatus }, content.panel)
    .isReadOnly;
}

function positionSectionOf(view: PanelView): PositionSection | undefined {
  if (view.kind !== "open") return undefined;
  return view.sections.find(
    (section): section is PositionSection => section.kind === "position",
  );
}

/** A hover that ends with its handle never sends `blur` or `pointerleave`: unmounting does not fire them. */
function useClearOutlineWhenGone(selectedId: string | undefined): void {
  useEffect(() => clearPositionOutline, [selectedId]);
}

interface MoveHandleLayout {
  readonly kind: "move";
  readonly side: MoveSide;
  readonly glyph: "‹" | "›";
  readonly point: CanvasPoint;
  readonly button: PositionMoveButton;
}

interface ExtendHandleLayout {
  readonly kind: "extend";
  readonly side: MoveSide;
  readonly point: CanvasPoint;
  readonly button: PositionExtendButton;
}

export type HandleLayout = MoveHandleLayout | ExtendHandleLayout;

function useHandleLayout(
  section: PositionSection | undefined,
): readonly HandleLayout[] {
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
  const clearance = useHandleClearance();

  return useMemo(() => {
    if (!section || !project || selection?.kind !== "placement") return [];
    const selected = records.find((record) => record.id === selection.id);
    if (!selected) return [];
    return layoutHandles({
      selected,
      voids,
      roomWidthM: roomWidthMm / MM_PER_M,
      section,
      project,
      clearance,
    });
  }, [
    section,
    project,
    viewRevision,
    records,
    voids,
    roomWidthMm,
    selection,
    clearance,
  ]);
}

const MM_PER_M = 1000;

/** What a handle reads of the selected body: the wall it stands on and its frame (§3.1), never a mesh. */
export type SelectedFrame = Pick<PlacementRecord, "wall" | "frame">;

export interface HandleLayoutInput {
  readonly selected: SelectedFrame;
  readonly voids: readonly VoidRecord[];
  readonly roomWidthM: number;
  readonly section: PositionSection;
  readonly project: ProjectRoomPoint;
  /** Chrome drawn over the canvas that a move handle must not stand under; absent where none is drawn. */
  readonly clearance?: HandleClearance | undefined;
}

/**
 * Where each handle stands, in canvas pixels. Pure: the camera and the room arrive as `project`.
 *
 * ‹ and › are anchored on the selected frame's own along-wall edges (§3.1: the opening, never a mesh), at mid-height
 * on its front plane, and bound to the side of the wall each edge is on. Which glyph a handle wears is decided by
 * where its edge lands relative to the other's, so a wall that reads reversed on screen swaps the glyphs and leaves
 * the bindings alone. A handle whose anchor is off the canvas is left out. One that would stand under chrome drawn over
 * the canvas is lifted clear of it (`clearOfCovers`) and keeps its side and glyph, which are read off the edges.
 */
export function layoutHandles(input: HandleLayoutInput): HandleLayout[] {
  const edges = edgePoints(input);
  const handles: HandleLayout[] = input.section.moves.flatMap((button) => {
    const point = edges[button.domainSide];
    if (!point.isOnCanvas) return [];
    return [
      {
        kind: "move" as const,
        side: button.domainSide,
        glyph: glyphAt(button.domainSide, edges),
        point: clearOfCovers({
          point,
          half: MOVE_HANDLE_HALF,
          clearance: input.clearance,
        }),
        button,
      },
    ];
  });
  const moveTargets = handles.map(({ point }) => point);
  for (const button of input.section.extensions) {
    const point = clearOfCoversAndMoveHandles({
      stepped: clearOfMoveTargets({
        anchor: extendAnchor(input, button),
        floorM: input.selected.frame.y0,
        project: input.project,
        moveTargets,
      }),
      moveTargets,
      clearance: input.clearance,
    });
    if (point.isOnCanvas)
      handles.push({ kind: "extend", side: button.domainSide, point, button });
  }
  return handles;
}

/** The sizes the stylesheet gives the controls, in CSS pixels, as half-extents of their boxes: a move handle is a
 *  44 px circle, *+N* a 62 × 72 pill (frame B2), and a clearance is kept between them. */
const MOVE_HANDLE_HALF_PX = 22;
const EXTEND_HALF_WIDTH_PX = 31;
const EXTEND_HALF_HEIGHT_PX = 36;
const MOVE_HANDLE_HALF: HalfExtents = {
  widthPx: MOVE_HANDLE_HALF_PX,
  heightPx: MOVE_HANDLE_HALF_PX,
};
const EXTEND_HALF: HalfExtents = {
  widthPx: EXTEND_HALF_WIDTH_PX,
  heightPx: EXTEND_HALF_HEIGHT_PX,
};
const CLEARANCE_PX = 6;
/** How far *+N* steps down its centre line for each test against the handles. */
const DESCENT_STEP_M = 0.02;

interface CoversAndMoveHandles {
  /** Where *+N* stands once it has stepped clear of the move handles. */
  readonly stepped: CanvasPoint;
  readonly moveTargets: readonly CanvasPoint[];
  readonly clearance: HandleClearance | undefined;
}

/**
 * *+N* is lifted off chrome over the canvas as a move handle is. A pill that stayed where it was is left as the
 * stepping put it. One that was lifted may now stand where a lifted move handle does, so it is cleared of the handles'
 * boxes in turn, which lifts it above them; that lift is upward, so it cannot return under what it was lifted off.
 */
function clearOfCoversAndMoveHandles({
  stepped,
  moveTargets,
  clearance,
}: CoversAndMoveHandles): CanvasPoint {
  const lifted = clearOfCovers({
    point: stepped,
    half: EXTEND_HALF,
    clearance,
  });
  if (lifted === stepped || !clearance) return lifted;
  return clearOfCovers({
    point: lifted,
    half: EXTEND_HALF,
    clearance: {
      canvas: clearance.canvas,
      covers: moveTargets.map((target) => boxAround(target, MOVE_HANDLE_HALF)),
    },
  });
}

interface ExtendClearance {
  readonly anchor: RoomPoint;
  /** The selected body's underside: *+N* never goes below it, so it stays in the gap. */
  readonly floorM: number;
  readonly project: ProjectRoomPoint;
  readonly moveTargets: readonly CanvasPoint[];
}

/**
 * *+N* is drawn over a move handle where a narrow gap puts them side by side, and being later in the layer it would
 * hide it. It steps down its own vertical centre line, in the room and not on the screen, until its box and the
 * handle's, with a clearance, no longer meet. It stops where its box would pass below the body's floor, so it stays
 * in the gap.
 */
function clearOfMoveTargets({
  anchor,
  floorM,
  project,
  moveTargets,
}: ExtendClearance): CanvasPoint {
  const reach = MOVE_HANDLE_HALF_PX + CLEARANCE_PX;
  const isMeeting = (point: CanvasPoint) =>
    moveTargets.some(
      (target) =>
        Math.abs(target.xPx - point.xPx) < reach + EXTEND_HALF_WIDTH_PX &&
        Math.abs(target.yPx - point.yPx) < reach + EXTEND_HALF_HEIGHT_PX,
    );
  const floor = project({ ...anchor, y: floorM });
  let point = project(anchor);
  for (
    let y = anchor.y - DESCENT_STEP_M;
    isMeeting(point) && y > floorM;
    y -= DESCENT_STEP_M
  ) {
    const lower = project({ ...anchor, y });
    if (lower.yPx + EXTEND_HALF_HEIGHT_PX > floor.yPx) break;
    point = lower;
  }
  return point;
}

type EdgePoints = Readonly<Record<MoveSide, CanvasPoint>>;

function edgePoints({ selected, roomWidthM, project }: HandleLayoutInput) {
  const { frame, wall } = selected;
  const offsetOf = (side: MoveSide) =>
    side === "higher" ? frame.w / 2 : -frame.w / 2;
  const at = (side: MoveSide) =>
    project(frontPlanePoint(wall, roomWidthM, frame, offsetOf(side)));
  return { lower: at("lower"), higher: at("higher") } satisfies EdgePoints;
}

/** The glyph by screen side: the edge that lands further left is the one a customer calls left. */
function glyphAt(side: MoveSide, edges: EdgePoints): "‹" | "›" {
  const own = edges[side].xPx;
  const other = edges[side === "lower" ? "higher" : "lower"].xPx;
  if (own === other) return side === "lower" ? "‹" : "›";
  return own < other ? "‹" : "›";
}

/** The point `alongOffsetM` from a frame's centre along its wall, on the frame's front plane at mid-height. The wall's
 *  own tangent and front normal give the directions, so +along is right on every wall (a rotation by `frame.ry` would
 *  reverse wall B). */
function frontPlanePoint(
  wall: PlacementRecord["wall"],
  roomWidthM: number,
  frame: Frame,
  alongOffsetM: number,
) {
  const { tangent, frontNormal } = getWallTransform(wall, roomWidthM);
  return {
    x: frame.x + tangent.x * alongOffsetM + frontNormal.x * (frame.d / 2),
    y: frame.y0 + frame.h / 2,
    z: frame.z + tangent.z * alongOffsetM + frontNormal.z * (frame.d / 2),
  };
}

/**
 * *+N* in the gap the offer spends: at the gap's own along-wall centre, at the selected body's mid-height, on the
 * gap's front plane. The gap is read from the void that fills it, because a mixed column's extent is not the selected
 * member's width (the offer's `fromMm` is the column's); when no void matches its width (a gap the wall's end caps),
 * the point is half a gap past the selected frame's edge.
 */
function extendAnchor(input: HandleLayoutInput, button: PositionExtendButton) {
  const { selected, voids, roomWidthM } = input;
  const gapVoid = nearestGapVoid(selected, voids, button);
  if (gapVoid) {
    // The void's own plan point and depth, at the selected body's height.
    const gapFrame = { ...gapVoid, y0: selected.frame.y0, h: selected.frame.h };
    return frontPlanePoint(selected.wall, roomWidthM, gapFrame, 0);
  }
  const direction = button.domainSide === "higher" ? 1 : -1;
  const halfGapM = button.gapMm / MM_PER_M / 2;
  return frontPlanePoint(
    selected.wall,
    roomWidthM,
    selected.frame,
    direction * (selected.frame.w / 2 + halfGapM),
  );
}

/** Whole millimetres, as the document keeps them: a void's metres differ from the gap's by float noise only. */
const GAP_WIDTH_TOLERANCE_MM = 1;

/** The void as wide as the gap, centred beyond the selected body's edge on the offer's side, and nearest to it. */
function nearestGapVoid(
  selected: SelectedFrame,
  voids: readonly VoidRecord[],
  button: PositionExtendButton,
): VoidRecord | undefined {
  const direction = button.domainSide === "higher" ? 1 : -1;
  const selectedAlong = alongOf(selected.wall, selected.frame);
  const distanceTowards = (gap: VoidRecord) =>
    (alongOf(gap.wall, gap) - selectedAlong) * direction;
  return voids
    .filter(
      (gap) =>
        gap.wall === selected.wall &&
        // Beyond the body's own half-width: an empty level of the selected column has the column's width, and its
        // centre can drift a few millimetres off the body's.
        distanceTowards(gap) > selected.frame.w / 2 &&
        Math.abs(gap.w * MM_PER_M - button.gapMm) <= GAP_WIDTH_TOLERANCE_MM,
    )
    .sort((left, right) => distanceTowards(left) - distanceTowards(right))[0];
}

/** The along-wall coordinate of a plan point: `x` on wall A, `z` on B and C (the tangent's own axis). */
function alongOf(
  wall: PlacementRecord["wall"],
  point: { readonly x: number; readonly z: number },
): number {
  return wall === "A" ? point.x : point.z;
}

interface HandleActionsInput {
  /** The handle's own name for the bridge (`ownerOf`). */
  readonly owner: string;
  readonly action: PositionAction;
  /** What the panel's confirmation says if the click applies. */
  readonly outcome: PositionOutcome;
  readonly isDisabled: boolean;
  /** Told when the pointer or focus arrives (`true`) and leaves (`false`). */
  readonly onActiveChange?: (isActive: boolean) => void;
}

/** What hovering or focusing a handle shows, and what a click does: one action, by the handle's own domain side. A
 *  refused action previews nothing (`positionPreview` answers `undefined`) and a click on it applies nothing. */
function handleActionsFor({
  owner,
  action,
  outcome,
  isDisabled,
  onActiveChange,
}: HandleActionsInput) {
  const arrive = () => {
    onActiveChange?.(true);
    showPositionPreview(action, owner);
  };
  const leave = () => {
    onActiveChange?.(false);
    clearPositionPreview(owner);
  };
  return {
    onPointerEnter: arrive,
    onFocus: arrive,
    onPointerLeave: leave,
    onBlur: leave,
    onClick: () => {
      if (!isDisabled) applyPositionAction(action, outcome);
    },
    // The canvas begins an orbit on a pointer down it receives. The layer is a sibling of it, not inside it, so
    // nothing reaches the canvas; this keeps it so for any ancestor that ever listens.
    onPointerDown: (event: SyntheticEvent) => {
      event.stopPropagation();
    },
  };
}

/** A handle that goes away while it holds the pointer or focus (its anchor orbited off the canvas, or its offer
 *  vanished) never sends `blur` or `pointerleave`, and would leave its preview on screen. An applied outline is
 *  never touched by this. */
function useClearPreviewOnUnmount(owner: string): void {
  useEffect(
    () => () => {
      clearPositionPreview(owner);
    },
    [owner],
  );
}

/** Names the handle to the bridge, so a preview is cleared only by the handle that asked for it. */
function ownerOf(handle: HandleLayout): string {
  return `${handle.kind}-${handle.side}`;
}

function MoveHandle({ handle }: { readonly handle: MoveHandleLayout }) {
  useClearPreviewOnUnmount(ownerOf(handle));
  const { button } = handle;
  return (
    <button
      type="button"
      className={styles.handle}
      style={positionOf(handle.point)}
      aria-label={button.accessibleName}
      aria-disabled={button.isDisabled}
      title={button.reason}
      data-testid="canvas-handle-move"
      data-side={handle.side}
      data-glyph={handle.glyph}
      {...handleActionsFor({
        owner: ownerOf(handle),
        action: { kind: "move", side: handle.side },
        // The side the customer sees this handle on, which the camera decides: after an orbit the glyph can disagree with
        // the panel's static mapping, and the line must say what the glyph on the clicked handle said.
        outcome: {
          kind: "move",
          screenSide: handle.glyph === "‹" ? "left" : "right",
        },
        isDisabled: button.isDisabled,
      })}
    >
      <span aria-hidden="true">{handle.glyph}</span>
    </button>
  );
}

function ExtendHandle({ handle }: { readonly handle: ExtendHandleLayout }) {
  useClearPreviewOnUnmount(ownerOf(handle));
  const content = useContent();
  const { button } = handle;
  const [isActive, setActive] = useState(false);
  return (
    <button
      type="button"
      className={`${styles.handle ?? ""} ${styles.extend ?? ""}`}
      style={positionOf(handle.point)}
      aria-label={button.accessibleName}
      aria-disabled={button.isDisabled}
      title={button.reason}
      data-testid="canvas-handle-extend"
      data-side={handle.side}
      {...handleActionsFor({
        owner: ownerOf(handle),
        action: { kind: "extend", side: handle.side },
        outcome: { kind: "extend", widthMm: button.widthMm },
        isDisabled: button.isDisabled,
        onActiveChange: setActive,
      })}
    >
      <svg
        aria-hidden="true"
        width="18"
        height="14"
        viewBox="0 0 18 14"
        className={styles.extendMark}
      >
        <path
          d="M1 7h16M5 3L1 7l4 4M13 3l4 4-4 4"
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
      <span aria-hidden="true">{button.label}</span>
      {isActive && !button.isDisabled && (
        <span className={styles.widthTag} data-testid="canvas-handle-width">
          {content.panel.widthValue(button.widthMm)}
        </span>
      )}
    </button>
  );
}

function positionOf(point: CanvasPoint): CSSProperties {
  return { left: `${String(point.xPx)}px`, top: `${String(point.yPx)}px` };
}
