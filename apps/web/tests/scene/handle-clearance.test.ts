// Where a handle stands when chrome drawn over the canvas would hide it. Every number is written out as a literal: the
// card is the owner's measured one (x 24, y 720, 300 x 156 on a 1440 x 900 canvas), the handle a 44 px box.
import { describe, expect, it } from "vitest";

import {
  clearOfCovers,
  COVER_GAP_PX,
  type HandleClearance,
  type PixelBox,
} from "@/scene/handle-clearance";
import type { CanvasPoint } from "@/scene/scene-projection-registry";

const HALF_PX = 22;
const MOVE_HALF = { widthPx: HALF_PX, heightPx: HALF_PX };
const CARD: PixelBox = { left: 24, top: 720, right: 324, bottom: 876 };
const CANVAS = { widthPx: 1440, heightPx: 900 };
const WITH_CARD: HandleClearance = { covers: [CARD], canvas: CANVAS };

function at(xPx: number, yPx: number): CanvasPoint {
  return { xPx, yPx, isOnCanvas: true };
}

function clearedBy(
  clearance: HandleClearance | undefined,
  point: CanvasPoint,
): CanvasPoint {
  return clearOfCovers({ point, half: MOVE_HALF, clearance });
}

function cleared(point: CanvasPoint): CanvasPoint {
  return clearedBy(WITH_CARD, point);
}

describe("a handle that would stand under the card", () => {
  it("is lifted straight up to sit just above the card's top edge, at the same x", () => {
    const lifted = cleared(at(67, 753));

    expect(lifted.xPx).toBe(67);
    expect(lifted.yPx).toBe(CARD.top - COVER_GAP_PX - HALF_PX);
  });

  it("ends with its whole box clear of the card, a gap above it", () => {
    const lifted = cleared(at(200, 800));

    expect(lifted.yPx + HALF_PX).toBeLessThanOrEqual(CARD.top - COVER_GAP_PX);
  });

  it("is lifted when only part of its box meets the card (its centre is beside the card)", () => {
    const lifted = cleared(at(CARD.right + HALF_PX / 2, 800));

    expect(lifted).toEqual(at(CARD.right + HALF_PX / 2, 690));
  });

  it("is lifted when the gap alone, not the card itself, would be broken", () => {
    const lifted = cleared(at(200, CARD.top - HALF_PX - COVER_GAP_PX / 2));

    expect(lifted.yPx).toBe(CARD.top - COVER_GAP_PX - HALF_PX);
  });

  it("keeps the rest of the point it was given", () => {
    expect(cleared({ xPx: 67, yPx: 753, isOnCanvas: true }).isOnCanvas).toBe(
      true,
    );
  });
});

describe("a handle the card does not reach", () => {
  it("is left exactly where it was when it is above the gap", () => {
    const point = at(67, CARD.top - HALF_PX - COVER_GAP_PX - 1);

    expect(cleared(point)).toBe(point);
  });

  it("is left where it was when it only touches the gap's edge", () => {
    const point = at(67, CARD.top - HALF_PX - COVER_GAP_PX);

    expect(cleared(point)).toBe(point);
  });

  it("is left where it was when it is beside the card", () => {
    const point = at(CARD.right + COVER_GAP_PX + HALF_PX, 800);

    expect(cleared(point)).toBe(point);
  });

  it("is left where it was when it is below the card", () => {
    const point = at(67, CARD.bottom + COVER_GAP_PX + HALF_PX);

    expect(cleared(point)).toBe(point);
  });
});

describe("no card", () => {
  it("leaves a handle where it was when nothing is drawn over the canvas", () => {
    const point = at(67, 753);

    expect(clearedBy(undefined, point)).toBe(point);
    expect(clearedBy({ covers: [], canvas: CANVAS }, point)).toBe(point);
  });
});

describe("where the place above the card is off the canvas", () => {
  const TALL_CARD: PixelBox = { left: 24, top: 40, right: 324, bottom: 876 };
  const tall: HandleClearance = { covers: [TALL_CARD], canvas: CANVAS };

  it("takes the nearest clear place on the canvas, beside the card at the handle's height", () => {
    const moved = clearedBy(tall, at(100, 500));

    expect(moved).toEqual(at(TALL_CARD.right + COVER_GAP_PX + HALF_PX, 500));
  });

  it("takes the nearer of two clear places", () => {
    const covers: HandleClearance = {
      covers: [{ left: 100, top: 30, right: 1340, bottom: 876 }],
      canvas: CANVAS,
    };

    const moved = clearedBy(covers, at(1300, 500));

    expect(moved.xPx).toBe(1340 + COVER_GAP_PX + HALF_PX);
  });

  it("holds the lifted place inside the canvas when no side is clear", () => {
    const wall: HandleClearance = {
      covers: [{ left: 0, top: 10, right: 1440, bottom: 900 }],
      canvas: CANVAS,
    };

    const moved = clearedBy(wall, at(100, 500));

    expect(moved).toEqual(at(100, HALF_PX));
  });
});

describe("more than one cover", () => {
  it("lifts clear of both when the place above the first is under the second", () => {
    const upper: PixelBox = { left: 0, top: 560, right: 400, bottom: 690 };
    const clearance: HandleClearance = {
      covers: [CARD, upper],
      canvas: CANVAS,
    };

    const moved = clearedBy(clearance, at(100, 750));

    expect(moved.yPx).toBe(upper.top - COVER_GAP_PX - HALF_PX);
  });
});

describe("a control that is not square", () => {
  const PILL_HALF = { widthPx: 31, heightPx: 36 };

  it("is lifted by its own half-height, not the move handle's", () => {
    const lifted = clearOfCovers({
      point: at(200, 800),
      half: PILL_HALF,
      clearance: WITH_CARD,
    });

    expect(lifted).toEqual(at(200, CARD.top - COVER_GAP_PX - 36));
  });

  it("is lifted when only its wider box reaches the card", () => {
    const beside = CARD.right + COVER_GAP_PX + 25;

    const pill = clearOfCovers({
      point: at(beside, 800),
      half: PILL_HALF,
      clearance: WITH_CARD,
    });
    const handle = clearOfCovers({
      point: at(beside, 800),
      half: MOVE_HALF,
      clearance: WITH_CARD,
    });

    expect(pill.yPx).toBe(CARD.top - COVER_GAP_PX - 36);
    expect(handle).toEqual(at(beside, 800));
  });
});
