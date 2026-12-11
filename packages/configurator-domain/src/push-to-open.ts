// Does this front open without a handle bar on it: the one predicate, called by everything that needs
// the answer (ADR 0092 decision 3).
//
// A front carries a bar or a push mechanism, never both: a door leaf's latch and a drawer's push runner are
// manufacturer costs that must be priced, and a front with a bar needs neither. Scene and pricing must decide
// this by this one call, never separately. see ADR 0092 decision 3
//
// Its own module: not in `bands.ts` (band vocabulary in metres), and not in `hardware-mechanisms.ts`,
// which the adapter must not import to decide whether to draw a bar.
import type { Handle } from "./design.js";
import {
  resolvedHandleOf,
  type KitchenHandleSettings,
} from "./kitchen-handle/kitchen-handle.js";

/** §6.5's mode: the bars are built and hidden rather than omitted, so the choice stays reversible
 *  wherever the customer has one. */
const PUSH_TO_OPEN: Handle = "push";

/** The top row's floor in millimetres: §6.5's module line in the document's unit (§12). The one place the
 *  line is written as a comparison; `push-to-open.test.ts` holds it to the literal 2200. */
export const TOP_ROW_Y0_MM = 2_200;

/** Whether a body standing on this floor is on the top row: §6.5's module line, derived here and nowhere else. Every
 *  reader (price, scene, panel) asks it, so a change to the line moves them all together. */
export function isTopRowFloorMm(y0Mm: number): boolean {
  return y0Mm >= TOP_ROW_Y0_MM;
}

/** Whether a body standing below the module line still rises past it, as a lift-up over a fridge does: nothing stands
 *  above it in the top row's slot, so it is the top cabinet of its column (ADR 0195 Amendment A, A3). */
export function risesIntoTheTopRow(body: {
  readonly y0Mm: number;
  readonly heightMm: number;
}): boolean {
  return (
    !isTopRowFloorMm(body.y0Mm) && body.y0Mm + body.heightMm > TOP_ROW_Y0_MM
  );
}

/** Whether a body is its column's top cabinet: on the top row, or rising into it from below. A lift-up there lifts in
 *  one piece and keeps push (ADR 0195 Amendment A). */
export function isTopCabinet(body: {
  readonly y0Mm: number;
  readonly heightMm: number;
}): boolean {
  return isTopRowFloorMm(body.y0Mm) || risesIntoTheTopRow(body);
}

/**
 * The three facts the answer is made of: where the front's floor is, what mode the *document* records,
 * and whether the body's definition permits a mode at all. A parameter object so the facts cannot be
 * transposed. `DisplayEntry.y0Mm` supplies the floor directly and a
 * `PlacementRecord`'s `frame.y0` through `toMillimetres`; the millimetre unit is the document's own (§12).
 */
export interface PushToOpenQuery {
  /** The front's floor, in whole millimetres — not its height. */
  readonly y0Mm: number;
  /** The mode the placement records, absent when the customer has chosen none (§6.5). */
  readonly recordedHandle: Handle | undefined;
  /** The design's kitchen handle settings, followed by a cabinet with none of its own below the top row. */
  readonly kitchenSettings: KitchenHandleSettings;
  /** Whether this body's own definition permits a recorded mode (`BodyDefinition.canHandle`). */
  readonly canHandle: boolean;
  /** Whether this body's doors open on a lift (`opensOnALift`): below the top row it then never opens by push. */
  readonly opensOnALift?: boolean;
  /** Whether the body rises past the module line from below it (`risesIntoTheTopRow`). Absent reads as false. */
  readonly risesIntoTheTopRow?: boolean;
}

/**
 * True when this front's handle bar is not on it, so it opens by a latch and the latch is billed.
 *
 * - The resolved handle (`resolvedHandleOf`) decides, but only where the definition permits one:
 *   `carriedAppearance` refuses to carry a mode onto a body that cannot take it, but a hand-edited or
 *   migrated document can mismatch, and a `push` on `fridge-free` (whose doors build `handle_bar`
 *   meshes) would hide bars no panel control can turn back on and bill latches for them.
 * - Otherwise the slot decides (ADR 0011 Gap C): §6.5 ships the top row push-to-open by module line,
 *   not by catalogue band.
 *
 * `canHandle: false` disqualifies the recorded mode and nothing more. It does not exempt a body from
 * latches or claim the front has no bar: a body that takes no handle but has a front that opens, standing on
 * the top row, still has its bar hidden by the slot, cannot be turned back on, and takes a latch. No catalogue
 * row is in that case: every `canHandle: false` row has no opening front, and the capability-parity gate holds it.
 */
export function isPushToOpen(front: PushToOpenQuery): boolean {
  const handle = resolvedHandleAt(front);
  return handle === undefined
    ? isTopRowFloorMm(front.y0Mm)
    : handle === PUSH_TO_OPEN;
}

/**
 * The handle this front wears, the same resolution `isPushToOpen` decides by: `undefined` where the definition takes
 * none. Exported so the scene's bar colour reads what its bar visibility reads, never `recordedHandle` alone.
 */
export function resolvedHandleAt(front: PushToOpenQuery): Handle | undefined {
  return resolvedHandleOf({
    ownHandle: front.recordedHandle,
    kitchenSettings: front.kitchenSettings,
    canHandle: front.canHandle,
    isTopRow: isTopRowFloorMm(front.y0Mm),
    opensOnALift: front.opensOnALift === true,
    risesIntoTheTopRow: front.risesIntoTheTopRow === true,
  });
}

/** `PushToOpenQuery` plus how many fronts open, asked only when it decides the answer: counting fronts refuses a body
 *  whose declaration cannot be read, and a list of bodies must stay total over one (the price names that failure). */
export interface WornHandleQuery extends PushToOpenQuery {
  readonly countOpeningFronts: () => number;
}

/**
 * The handle this body is read as wearing: the resolved one, else push-to-open when the body opens without a bar and
 * has a front that opens (a door leaf takes a latch, a drawer a push runner). A body with nothing that opens (an open
 * shelf on the top row) is billed neither and draws no bar, so it wears nothing; a top-row body that takes no handle but
 * has doors would wear push. The corner wall units are not that case: they resolve a handle of their own (ADR 0182),
 * so `wall-corner-return-570-top` wears the kitchen's top-row handle, `push` by default.
 */
export function wornHandleAt(front: WornHandleQuery): Handle | undefined {
  const resolved = resolvedHandleAt(front);
  if (resolved !== undefined) return resolved;
  return isPushToOpen(front) && front.countOpeningFronts() > 0
    ? PUSH_TO_OPEN
    : undefined;
}
