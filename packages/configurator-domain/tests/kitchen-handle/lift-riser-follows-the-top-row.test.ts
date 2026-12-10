// ADR 0195 Amendment A3, owner ruling 2026-12-10: "push to open, like top cabinets". A lift-up that rises into the top
// row (a lift over a fridge or an oven column) is a top cabinet's front, so with no handle of its own it follows the
// top row's handle, `topRowHandle ?? push`, not the kitchen's `handle`. A hinged riser and a lift that stays below the
// module line follow the kitchen's handle as before.
import { describe, expect, it } from "vitest";

import type { Design, DesignPlacement, Handle } from "../../src/design.js";
import {
  KITCHEN_L_BODY_CATALOG,
  KITCHEN_L_DESIGN,
} from "../../src/fixtures/kitchen-l-design.js";
import { countHardwareMechanisms } from "../../src/hardware-mechanisms.js";
import {
  resolvedHandleOf,
  type KitchenHandleSettings,
} from "../../src/kitchen-handle/kitchen-handle.js";
import { describeSelection } from "../../src/queries/describe-selection.js";
import { projectDesignForDisplay } from "../../src/queries/design-projection.js";
import { syntheticWorld } from "../support/synthetic-world.js";

const RISER = {
  isTopRow: false,
  opensOnALift: true,
  risesIntoTheTopRow: true,
} as const;
const HINGED_RISER = { ...RISER, opensOnALift: false } as const;
const LIFT_BELOW_THE_LINE = { ...RISER, risesIntoTheTopRow: false } as const;

function worn(
  facts: typeof RISER | typeof HINGED_RISER | typeof LIFT_BELOW_THE_LINE,
  kitchenSettings: KitchenHandleSettings,
  ownHandle?: Handle,
): Handle | undefined {
  return resolvedHandleOf({
    ownHandle,
    kitchenSettings,
    canHandle: true,
    ...facts,
  });
}

describe("a lift-up rising into the top row, with no handle of its own, wears the top row's handle", () => {
  it("is push under a steel kitchen, the top row's default", () => {
    expect(worn(RISER, { handle: "steel" })).toBe("push");
  });

  it("is push under a kitchen that names no handle at all", () => {
    expect(worn(RISER, {})).toBe("push");
  });

  it("is the kitchen's topRowHandle when it names one, whatever the kitchen's own handle", () => {
    expect(worn(RISER, { handle: "steel", topRowHandle: "black" })).toBe(
      "black",
    );
    expect(worn(RISER, { handle: "push", topRowHandle: "steel" })).toBe(
      "steel",
    );
  });

  it("keeps a handle of its own over the top row's", () => {
    expect(
      worn(RISER, { handle: "steel", topRowHandle: "push" }, "black"),
    ).toBe("black");
  });
});

describe("what does not rise as a lift follows the kitchen's handle, as before", () => {
  it("a hinged riser wears the kitchen's handle, not the top row's", () => {
    expect(worn(HINGED_RISER, { handle: "black", topRowHandle: "steel" })).toBe(
      "black",
    );
    expect(worn(HINGED_RISER, { handle: "steel" })).toBe("steel");
  });

  it("a lift below the module line wears the kitchen's bar, whatever the top row's handle", () => {
    expect(
      worn(LIFT_BELOW_THE_LINE, { handle: "black", topRowHandle: "steel" }),
    ).toBe("black");
  });

  it("a lift below the module line in a push kitchen wears the default bar, never push", () => {
    expect(
      worn(LIFT_BELOW_THE_LINE, { handle: "push", topRowHandle: "push" }),
    ).toBe("steel");
  });
});

/** A lift-up over a fridge: its floor is under the module line (2200 mm), its top rises past it. */
const OVER_FRIDGE: DesignPlacement = {
  id: "under-test",
  wall: "A",
  alongMm: 1000,
  y0Mm: 1850,
  body: { buildId: "wall-lift", widthMm: 600, heightMm: 750 },
};

function overFridgeIn(settings: Design["settings"]) {
  const world = syntheticWorld([OVER_FRIDGE]);
  const design: Design = { ...world.design, settings };
  const [entry] = projectDesignForDisplay(
    design,
    KITCHEN_L_BODY_CATALOG,
  ).flatMap((group) => group.entries);
  if (entry === undefined) throw new Error("the lift was not projected");
  const selected = describeSelection({
    records: world.records,
    voids: world.voids,
    catalog: KITCHEN_L_BODY_CATALOG,
    target: { kind: "placement", id: "under-test" },
    kitchenSettings: settings ?? {},
  });
  const counts = countHardwareMechanisms([entry], KITCHEN_L_BODY_CATALOG);
  return {
    listed: entry.wornHandle,
    panel: selected?.defaultHandle,
    latches: counts.pushToOpen + counts.pushRunners,
  };
}

describe("the list, the panel and the price read that one rule for a lift over a fridge", () => {
  const baseSettings = KITCHEN_L_DESIGN.settings;

  it("a steel kitchen: all three say push, and one latch is billed", () => {
    expect(overFridgeIn({ ...baseSettings, handle: "steel" })).toEqual({
      listed: "push",
      panel: "push",
      latches: 1,
    });
  });

  it("a kitchen whose top row is black: all three say black, and no latch is billed", () => {
    expect(
      overFridgeIn({ ...baseSettings, handle: "steel", topRowHandle: "black" }),
    ).toEqual({ listed: "black", panel: "black", latches: 0 });
  });
});
