// M21 W5 S5: the judge the editor's guard and the presets share. It is the domain's own `addedGatedPlacements`, told which
// types are premium by the page's list, so what it counts is exactly what the server counts on a save.
import { KITCHEN_L_BODY_CATALOG } from "@lemnaria/configurator-domain";
import type { Design } from "@lemnaria/configurator-domain";
import { describe, expect, it } from "vitest";

import { lockedTypeAddedBy } from "../../src/entitlement/cabinet-locks";
import {
  FIRST_WALL_UNIT,
  PREMIUM_TYPE_ID,
  SEEDED_KITCHEN,
  SECOND_WALL_UNIT,
  kitchenHoldingPremium,
  kitchenHoldingTwoPremium,
  swappedInto,
} from "../support/premium-candidates";

const LOCKED = [PREMIUM_TYPE_ID];
const NO_SUCH_CABINET = "no-such-cabinet";

function judge(before: Design, after: Design, lockedTypes: readonly string[]) {
  return lockedTypeAddedBy(
    { before, after },
    lockedTypes,
    KITCHEN_L_BODY_CATALOG,
  );
}

/** The seeded kitchen with one body's raw id replaced, as a rebuild or an unplaceable id would leave it. */
function withBodyIdOf(
  design: Design,
  placementId: string,
  buildId: string,
): Design {
  return {
    ...design,
    placements: design.placements.map((placement) =>
      placement.id === placementId
        ? { ...placement, body: { ...placement.body, buildId } }
        : placement,
    ),
  };
}

describe("lockedTypeAddedBy", () => {
  it("names a listed type the change adds", () => {
    expect(judge(SEEDED_KITCHEN, kitchenHoldingPremium(), LOCKED)).toBe(
      PREMIUM_TYPE_ID,
    );
  });

  it("names nothing for the same change when the type is not listed", () => {
    expect(judge(SEEDED_KITCHEN, kitchenHoldingPremium(), [])).toBeUndefined();
    expect(
      judge(SEEDED_KITCHEN, kitchenHoldingPremium(), ["tall-pantry"]),
    ).toBeUndefined();
  });

  it("names whichever type is listed: nothing in the judge belongs to wall-lift", () => {
    const withExtraHood = swappedInto(SEEDED_KITCHEN, FIRST_WALL_UNIT, "hood");

    expect(judge(SEEDED_KITCHEN, withExtraHood, ["hood"])).toBe("hood");
    expect(
      judge(SEEDED_KITCHEN, withExtraHood, [PREMIUM_TYPE_ID]),
    ).toBeUndefined();
  });

  it("names nothing when the design holds the same count as before, so a held body can move, resize and stay", () => {
    expect(
      judge(kitchenHoldingPremium(), kitchenHoldingPremium(), LOCKED),
    ).toBeUndefined();
  });

  it("names nothing when the count falls", () => {
    expect(
      judge(kitchenHoldingTwoPremium(), kitchenHoldingPremium(), LOCKED),
    ).toBeUndefined();
    expect(
      judge(kitchenHoldingPremium(), SEEDED_KITCHEN, LOCKED),
    ).toBeUndefined();
  });

  it("names a second body of a type the design already holds, since the count rose", () => {
    expect(
      judge(kitchenHoldingPremium(), kitchenHoldingTwoPremium(), LOCKED),
    ).toBe(PREMIUM_TYPE_ID);
  });

  it("names a body put back after it was removed, which a count against the load would let through", () => {
    const removed = SEEDED_KITCHEN;
    const putBack = kitchenHoldingPremium();

    expect(judge(removed, putBack, LOCKED)).toBe(PREMIUM_TYPE_ID);
  });

  it("names nothing for a body moved from one wall unit to another", () => {
    const moved = swappedInto(
      SEEDED_KITCHEN,
      SECOND_WALL_UNIT,
      PREMIUM_TYPE_ID,
    );

    expect(judge(kitchenHoldingPremium(), moved, LOCKED)).toBeUndefined();
  });

  it("judges by the type a seeded body resolves to, not by the raw id it carries", () => {
    const [seeded] = SEEDED_KITCHEN.placements.filter(({ id }) => id === "p8");
    expect(seeded?.body.buildId).toBe("wall-2door-600");
    const rebuilt = withBodyIdOf(SEEDED_KITCHEN, "p8", "wall-cabinet");

    expect(judge(SEEDED_KITCHEN, rebuilt, ["wall-cabinet"])).toBeUndefined();
    expect(judge(rebuilt, SEEDED_KITCHEN, ["wall-cabinet"])).toBeUndefined();
  });

  it("names a body the catalogue cannot place, by its id, whenever the list is not empty", () => {
    const unplaceable = withBodyIdOf(SEEDED_KITCHEN, "p8", NO_SUCH_CABINET);

    expect(judge(SEEDED_KITCHEN, unplaceable, LOCKED)).toBe(NO_SUCH_CABINET);
  });

  it("answers an empty list without judging: an unplaceable body locks nothing for an organization that locks nothing", () => {
    const unplaceable = withBodyIdOf(SEEDED_KITCHEN, "p8", NO_SUCH_CABINET);

    expect(judge(SEEDED_KITCHEN, unplaceable, [])).toBeUndefined();
  });
});
