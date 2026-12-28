// The rule behind a consumer organization's document: a body past its wall first, then no body at all, nothing about a
// price. Fit is the fit query's answer, handed in.
import { describe, expect, it } from "vitest";

import {
  DocumentFactsContradictionError,
  findOverflowingPlacementIds,
  judgeDocumentEligibility,
  KITCHEN_L_DESIGN,
  type Design,
} from "../../src/index.js";

const NO_BODIES: Design = { ...KITCHEN_L_DESIGN, placements: [] };

function withFirstBodyPastItsWall(): Design {
  const [first, ...rest] = KITCHEN_L_DESIGN.placements;
  if (first === undefined) throw new Error("the sample kitchen holds no body");
  return {
    ...KITCHEN_L_DESIGN,
    placements: [{ ...first, alongMm: 1_000_000 }, ...rest],
  };
}

describe("judgeDocumentEligibility", () => {
  it("allows a kitchen that holds a body and overflows nothing", () => {
    expect(
      judgeDocumentEligibility(
        KITCHEN_L_DESIGN,
        findOverflowingPlacementIds(KITCHEN_L_DESIGN),
      ),
    ).toEqual({ kind: "allowed" });
  });

  it("refuses a kitchen with no body as NO_CABINET", () => {
    expect(judgeDocumentEligibility(NO_BODIES, [])).toEqual({
      kind: "refused",
      refusal: { code: "NO_CABINET" },
    });
  });

  it("refuses a body past its wall, naming exactly the fit query's ids", () => {
    const design = withFirstBodyPastItsWall();
    const overflowing = findOverflowingPlacementIds(design);

    expect(overflowing).toHaveLength(1);
    expect(judgeDocumentEligibility(design, overflowing)).toEqual({
      kind: "refused",
      refusal: { code: "BODIES_PAST_WALL", placementIds: overflowing },
    });
  });

  it("keeps the fit list's own order, and refuses for the wall whatever else holds", () => {
    const [first, second] = KITCHEN_L_DESIGN.placements;
    if (first === undefined || second === undefined)
      throw new Error("the sample kitchen holds fewer than two bodies");

    expect(
      judgeDocumentEligibility(KITCHEN_L_DESIGN, [second.id, first.id]),
    ).toEqual({
      kind: "refused",
      refusal: {
        code: "BODIES_PAST_WALL",
        placementIds: [second.id, first.id],
      },
    });
  });

  it("throws, rather than refuses, when the fit list names a body the design does not hold", () => {
    expect(() => judgeDocumentEligibility(NO_BODIES, ["ghost"])).toThrow(
      DocumentFactsContradictionError,
    );
  });
});
