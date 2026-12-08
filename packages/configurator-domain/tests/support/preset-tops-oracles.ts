// What an adapted preset must hold over its tall bodies, written from the rule's statement (ADR 0183 Amendment A, ADR
// 0193 decisions 3 to 6) and from the adapted design alone: nothing here reads the step under test.
import { expect } from "vitest";

import type { Design, DesignPlacement } from "../../src/index.js";
import { cabinetDepthMmOf } from "../../src/index.js";
import { bodiesOwedOneIn } from "./over-owed-body.js";
import {
  bodiesOwedATopIn,
  cabinetsExactlyOver,
  isALargeU,
  standingOver,
  type AdaptedOk,
} from "./preset-tops.js";

export const FRIDGE_BUILD_ID = "fridge-free";
export const COLUMN_TOP_HEIGHT_MM = 400;
export const FRIDGE_TOP_HEIGHT_MM = 750;
/** A cabinet built to the kitchen's depth stands 39 mm short of it at the wall: 561 at 600 mm, 661 at 700 mm. */
const SEAT_DEPTH_BELOW_CABINET_DEPTH_MM = 39;
/** The fridge is 700 mm deep at every cabinet depth, so its cabinet is built to the deepest declared one. */
const FRIDGE_TOP_SEAT_DEPTH_MM = 661;

/** The cabinet owed over `body` in a design whose ceiling is at least 2600 mm and whose author left it bare. */
export function expectTheOwedTopOver(
  design: Design,
  owed: { readonly body: DesignPlacement; readonly topMm: number },
  label: string,
): void {
  const { body, topMm } = owed;
  const over = standingOver(design, body, topMm);
  expect(over, label).toHaveLength(1);
  expect(cabinetsExactlyOver(design, body, topMm), label).toEqual(over);
  const isFridge = body.body.buildId === FRIDGE_BUILD_ID;
  expect(over[0]?.body.buildId, label).toBe("wall-cabinet");
  expect(over[0]?.body.heightMm, label).toBe(
    isFridge ? FRIDGE_TOP_HEIGHT_MM : COLUMN_TOP_HEIGHT_MM,
  );
  expect(over[0]?.y0Mm, label).toBe(topMm);
  expect(over[0]?.body.seatDepthMm, label).toBe(
    isFridge
      ? FRIDGE_TOP_SEAT_DEPTH_MM
      : cabinetDepthMmOf(design) - SEAT_DEPTH_BELOW_CABINET_DEPTH_MM,
  );
}

/** Every tall body of `adapted` is topped, and none standing on a large U's back wall is. Returns how many were. */
export function expectEveryOwedBodyToppedAndTheBackWallBare(
  adapted: AdaptedOk,
  label: string,
): number {
  const { design } = adapted;
  const owed = bodiesOwedATopIn(design);
  for (const one of owed) {
    expectTheOwedTopOver(design, one, label);
  }
  if (isALargeU(design.room)) {
    for (const { body, topMm } of bodiesOwedOneIn(design)) {
      if (body.wall === "A") {
        expect(standingOver(design, body, topMm), label).toEqual([]);
      }
    }
  }
  return owed.length;
}

/** Whether two placements of one wall share any area, from the placements alone. */
function overlap(first: DesignPlacement, second: DesignPlacement): boolean {
  const isAlong =
    first.alongMm - first.body.widthMm / 2 <
      second.alongMm + second.body.widthMm / 2 &&
    second.alongMm - second.body.widthMm / 2 <
      first.alongMm + first.body.widthMm / 2;
  const isUp =
    first.y0Mm < second.y0Mm + second.body.heightMm &&
    second.y0Mm < first.y0Mm + first.body.heightMm;
  return first.wall === second.wall && isAlong && isUp;
}

/** The pairs of placements that overlap on their wall: none in a design a customer can be handed. */
export function overlappingPairsIn(
  design: Design,
): readonly (readonly [string, string])[] {
  const pairs: [string, string][] = [];
  design.placements.forEach((first, index) => {
    for (const second of design.placements.slice(index + 1)) {
      if (overlap(first, second)) pairs.push([first.id, second.id]);
    }
  });
  return pairs;
}

export function hasUniqueIds(design: Design): boolean {
  return (
    new Set(design.placements.map(({ id }) => id)).size ===
    design.placements.length
  );
}

/** The part of a placement the tops step must hold fixed for a tall body while the room works on it. */
export function whereItStands(placement: DesignPlacement) {
  return {
    wall: placement.wall,
    y0Mm: placement.y0Mm,
    buildId: placement.body.buildId,
    widthMm: placement.body.widthMm,
    heightMm: placement.body.heightMm,
  };
}

/** `value` with every object in it frozen in place, so a write through any alias throws. */
export function deepFrozen<Value>(value: Value): Value {
  if (typeof value === "object" && value !== null) {
    Object.values(value).forEach(deepFrozen);
    Object.freeze(value);
  }
  return value;
}
