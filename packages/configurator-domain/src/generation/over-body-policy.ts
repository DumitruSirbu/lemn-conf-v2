// The wall body generation owes over a body whose catalogue row declares one (ADR 0183 decisions 1 and 2, ADR 0193):
// the freestanding fridge's, and the tall columns' (tower, pantry, fridge housing). It is a step of its own, between
// the uppers and the top row. It carries a role of its own so that no Step 1 row counts it, and a stable id so a log
// is read the same way twice.
//
// The top row is composed only over placed uppers (ADR 0110 Amendment O9), and this body is neither an upper nor a
// hood, so nothing is attempted over it: the cabinet runs to the top of its opening, which is the ceiling, or 2600 mm
// where the module grid ends first.
import type { DesignRoom, DesignWall } from "../design.js";
import type { BodyCatalog } from "../void-engine.js";
import { isAWallBodyOwedOver } from "../wall-body-over-it.js";
import { isOnABaseOnlyBackWall } from "./upper-policy.js";

export type OverBodyRole = "over-body";

/** The role of the wall body over a placed body, and (`overBodyStepId`) its step id: `over-body:fridge`. */
export const OVER_BODY_ROLE: OverBodyRole = "over-body";
const OVER_BODY_STEP_ID_PREFIX = "over-body:";

export function overBodyStepId(plannedBaseId: string): string {
  return `${OVER_BODY_STEP_ID_PREFIX}${plannedBaseId}`;
}

/** Where the wall body owed over a body stands: on the body's declared top (ADR 0183 decision 1), so the catalogue's
 *  height is read here and no caller keeps a copy of it (ADR 0102). A row that declares no height has no top to stand
 *  on, which is a catalogue defect, so it throws. */
export function floorOfTheWallBodyOverBody(
  body: { readonly y0Mm: number; readonly buildId: string },
  catalog: BodyCatalog,
): number {
  const declaredHeightMm = catalog.get(body.buildId)?.nominalHeightMm;
  if (declaredHeightMm === undefined) {
    throw new Error(
      `over-body-policy: ${body.buildId} declares no height, so no wall body can stand on it`,
    );
  }
  return body.y0Mm + declaredHeightMm;
}

/** The one rule for "is a wall body owed over this body": its catalogue row declares one (ADR 0193 decision 2), and it
 *  does not stand on a large U's back wall, which keeps its exception (decision 5, N3 revised 11). Read by generation,
 *  and by the preset adaptation, over the body's wall and build id alone. */
export function isAWallBodyOwedOverBody(
  body: { readonly wall: DesignWall; readonly buildId: string },
  context: { readonly room: DesignRoom; readonly catalog: BodyCatalog },
): boolean {
  return (
    isAWallBodyOwedOver(context.catalog.get(body.buildId)) &&
    !isOnABaseOnlyBackWall(body.wall, context.room)
  );
}
