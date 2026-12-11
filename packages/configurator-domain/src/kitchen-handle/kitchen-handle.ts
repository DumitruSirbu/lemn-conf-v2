// The handle a cabinet wears: its own, else the kitchen's, else the slot's default. It resolves and never
// writes: a resolved value stored on a body would stop it following the kitchen (see `built-body.ts`).
// The top row never follows the kitchen's `handle`; it follows the kitchen's `topRowHandle`, else `TOP_ROW_HANDLE`.
// So does a lift rising into the top row (ADR 0195 A3).
// Lane H rulings: docs/milestones/M10-price-dashboard.md.
import type { DesignSettings, Handle } from "../design.js";
import { pickDefined } from "../pick-defined.js";

export const DEFAULT_HANDLE: Handle = "steel";

/** The handle that is no bar: the front opens by a push latch. */
const PUSH_HANDLE: Handle = "push";

export const TOP_ROW_HANDLE: Handle = PUSH_HANDLE;

/** The whole-kitchen settings the handle readers take, as one object rather than a lone value. */
export type KitchenHandleSettings = Pick<
  DesignSettings,
  "handle" | "topRowHandle"
>;

/** The kitchen's handle settings as the readers take them, built here so the price, the scene and the panel read one
 *  object and never a hand-copied pair. */
export function kitchenHandleSettingsOf(
  settings: DesignSettings | undefined,
): KitchenHandleSettings {
  return pickDefined(settings, ["handle", "topRowHandle"]);
}

/** A legacy `null` own handle is no choice: absent. Applied where a document becomes a record or a display entry, so
 *  no reader meets it and the resolver's return type stays `Handle | undefined`. */
export function ownHandleOf(recorded: Handle | undefined): Handle | undefined {
  const stored: unknown = recorded;
  return stored === null ? undefined : recorded;
}

export interface HandleResolutionQuery {
  readonly ownHandle: Handle | undefined;
  readonly kitchenSettings: KitchenHandleSettings;
  readonly canHandle: boolean;
  /** Decided by the caller from `isTopRowFloorMm` (`push-to-open.ts`), the one derivation of the module line. */
  readonly isTopRow: boolean;
  /** The body's doors open on a lift (`opensOnALift`, `front-population.ts`). Absent reads as false. */
  readonly opensOnALift?: boolean;
  /** The body rises past the module line from below it (`risesIntoTheTopRow`, `push-to-open.ts`). Absent reads as
   *  false. */
  readonly risesIntoTheTopRow?: boolean;
}

type LiftFacts = Pick<
  HandleResolutionQuery,
  "isTopRow" | "opensOnALift" | "risesIntoTheTopRow"
>;

/** ADR 0195 Amendment A: below the top row a lift-up flap is held shut by its lift, so it has no latch to push. A
 *  `push` it chose, or followed from the kitchen, gives way to the next handle in line. A top cabinet's lift — on the
 *  top row, or rising into it as one over a fridge does — is fitted with a push latch, so its `push` stands. */
export function refusesPushToOpen(query: LiftFacts): boolean {
  return (
    query.opensOnALift === true &&
    !query.isTopRow &&
    query.risesIntoTheTopRow !== true
  );
}

/** `undefined` when the body's definition takes no handle, whatever the kitchen says. */
export function resolvedHandleOf(
  query: HandleResolutionQuery,
): Handle | undefined {
  if (!takesAHandle(query.canHandle)) return undefined;
  // `!== undefined`, not `??`. Builders turn a legacy `null` into absence (`ownHandleOf`) before it gets here.
  if (query.ownHandle !== undefined && isWearable(query.ownHandle, query)) {
    return query.ownHandle;
  }
  return followedHandleOf(query);
}

function isWearable(handle: Handle, query: LiftFacts): boolean {
  return handle !== PUSH_HANDLE || !refusesPushToOpen(query);
}

/** What the panel marks when the cabinet has chosen nothing; a body that takes no handle gets the slot's. */
export function defaultHandleOf(
  query: Omit<HandleResolutionQuery, "ownHandle">,
): Handle {
  return followedHandleOf({
    ...query,
    kitchenSettings: takesAHandle(query.canHandle) ? query.kitchenSettings : {},
  });
}

function followedHandleOf(
  query: LiftFacts & Pick<HandleResolutionQuery, "kitchenSettings">,
): Handle {
  if (followsTheTopRow(query))
    return query.kitchenSettings.topRowHandle ?? TOP_ROW_HANDLE;
  const kitchenHandle = query.kitchenSettings.handle ?? DEFAULT_HANDLE;
  return isWearable(kitchenHandle, query) ? kitchenHandle : DEFAULT_HANDLE;
}

/** ADR 0195 A3: a lift that rises into the top row (over a fridge or an oven column) is a top cabinet's front, so
 *  with no choice of its own it follows the top row's handle, push to open by default. A hinged riser does not. */
function followsTheTopRow(query: LiftFacts): boolean {
  return (
    query.isTopRow ||
    (query.opensOnALift === true && query.risesIntoTheTopRow === true)
  );
}

// Compared against `true` after an `unknown` read: the catalogue is a supplied port, and a truthy
// non-boolean must not pass here when `hardware-mechanisms.ts` refuses it.
function takesAHandle(canHandle: boolean): boolean {
  const declaresHandleCapability: unknown = canHandle;
  return declaresHandleCapability === true;
}
