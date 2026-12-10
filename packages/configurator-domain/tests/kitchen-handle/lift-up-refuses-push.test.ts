// ADR 0195 Amendment A: below the top row a lift-up flap is held shut by its lift, so it never opens by push. A push it
// chose, or followed from the kitchen, gives way; on the top row the lift is fitted with a push latch and push stands.
import { describe, expect, it } from "vitest";

import { kindLabel } from "../../src/catalog.js";
import { setHandle } from "../../src/commands/set-appearance.js";
import type { DesignPlacement } from "../../src/design.js";
import { KITCHEN_L_BODY_CATALOG } from "../../src/fixtures/kitchen-l-design.js";
import { countHardwareMechanisms } from "../../src/hardware-mechanisms.js";
import { isPushToOpen, risesIntoTheTopRow } from "../../src/push-to-open.js";
import type { DisplayEntry } from "../../src/queries/design-projection.js";
import { describeSelection } from "../../src/queries/describe-selection.js";
import { syntheticWorld } from "../support/synthetic-world.js";

const OCCURRED_AT = "2026-12-10T00:00:00.000Z";
/** A wall-row floor: under §6.5's 2200 mm module line. */
const WALL_ROW_Y0_MM = 1450;
/** §6.5's module line, written out rather than read from the constant under test. */
const TOP_ROW_Y0_MM = 2200;

function wallPlacement(buildId: string, y0Mm: number): DesignPlacement {
  return {
    id: "under-test",
    wall: "A",
    alongMm: 1000,
    y0Mm,
    body: {
      buildId,
      widthMm: 600,
      heightMm: y0Mm >= TOP_ROW_Y0_MM ? 400 : 700,
    },
  };
}

function liftEntry(overrides: Partial<DisplayEntry>): DisplayEntry {
  return {
    placementId: "under-test",
    label: kindLabel("under_test"),
    wall: "A",
    band: "wall",
    rawBand: "wall",
    alongMm: 0,
    y0Mm: WALL_ROW_Y0_MM,
    widthMm: 600,
    heightMm: 700,
    kitchenSettings: {},
    buildId: "wall-lift",
    ...overrides,
  };
}

describe("a lift-up below the top row never opens by push", () => {
  it("is not push-to-open when the kitchen's handle is push", () => {
    expect(
      isPushToOpen({
        y0Mm: WALL_ROW_Y0_MM,
        recordedHandle: undefined,
        kitchenSettings: { handle: "push" },
        canHandle: true,
        opensOnALift: true,
      }),
    ).toBe(false);
  });

  it("is not push-to-open when it recorded push itself, and wears the kitchen's bar instead", () => {
    expect(
      isPushToOpen({
        y0Mm: WALL_ROW_Y0_MM,
        recordedHandle: "push",
        kitchenSettings: { handle: "black" },
        canHandle: true,
        opensOnALift: true,
      }),
    ).toBe(false);
  });

  it("a hinged wall cabinet beside it still opens by push under the same kitchen", () => {
    expect(
      isPushToOpen({
        y0Mm: WALL_ROW_Y0_MM,
        recordedHandle: undefined,
        kitchenSettings: { handle: "push" },
        canHandle: true,
        opensOnALift: false,
      }),
    ).toBe(true);
  });

  it("on the top row the lift keeps its push latch", () => {
    expect(
      isPushToOpen({
        y0Mm: TOP_ROW_Y0_MM,
        recordedHandle: undefined,
        kitchenSettings: {},
        canHandle: true,
        opensOnALift: true,
      }),
    ).toBe(true);
  });

  it("bills no push latch for a wall-lift in a push kitchen, and still bills its one lift", () => {
    const counts = countHardwareMechanisms(
      [liftEntry({ kitchenSettings: { handle: "push" } })],
      KITCHEN_L_BODY_CATALOG,
    );
    expect(counts.pushToOpen).toBe(0);
    expect(counts.lifts).toBe(1);
  });
});

describe("the panel and the command agree", () => {
  it("the panel marks the wall-lift as refusing push, and an ordinary wall cabinet as not", () => {
    const describe = (buildId: string) => {
      const world = syntheticWorld([wallPlacement(buildId, WALL_ROW_Y0_MM)]);
      return describeSelection({
        records: world.records,
        voids: world.voids,
        catalog: KITCHEN_L_BODY_CATALOG,
        target: { kind: "placement", id: "under-test" },
        kitchenSettings: { handle: "push" },
      });
    };
    const lift = describe("wall-lift");
    expect(lift?.refusesPushToOpen).toBe(true);
    expect(lift?.defaultHandle).toBe("steel");
    expect(describe("wall-cabinet")?.refusesPushToOpen).toBeUndefined();
  });

  it("setHandle refuses push on the wall-lift and accepts a bar", () => {
    const world = syntheticWorld([wallPlacement("wall-lift", WALL_ROW_Y0_MM)]);
    const asked = (handle: "push" | "black") =>
      setHandle({
        design: world.design,
        catalog: KITCHEN_L_BODY_CATALOG,
        target: { kind: "placement", id: "under-test" },
        handle,
        occurredAt: OCCURRED_AT,
      });

    const push = asked("push");
    expect(push.ok).toBe(false);
    expect(push.ok ? undefined : push.reason.code).toBe(
      "PUSH_TO_OPEN_NOT_ON_A_LIFT",
    );
    expect(asked("black").ok).toBe(true);
  });
});

/** A lift-up over a fridge: under the module line, but its top rises past it to the ceiling. */
const OVER_FRIDGE = { y0Mm: 1850, heightMm: 750 } as const;

describe("a lift-up rising into the top row is its column's top cabinet and keeps push", () => {
  it("rises into the top row only when its top passes the module line from below it", () => {
    expect(risesIntoTheTopRow(OVER_FRIDGE)).toBe(true);
    expect(risesIntoTheTopRow({ y0Mm: 1500, heightMm: 700 })).toBe(false);
    expect(risesIntoTheTopRow({ y0Mm: 1500, heightMm: 701 })).toBe(true);
    expect(risesIntoTheTopRow({ y0Mm: TOP_ROW_Y0_MM, heightMm: 400 })).toBe(
      false,
    );
  });

  it("opens by push under a push kitchen, and the latch is billed", () => {
    expect(
      isPushToOpen({
        y0Mm: OVER_FRIDGE.y0Mm,
        recordedHandle: undefined,
        kitchenSettings: { handle: "push" },
        canHandle: true,
        opensOnALift: true,
        risesIntoTheTopRow: true,
      }),
    ).toBe(true);
    const counts = countHardwareMechanisms(
      [liftEntry({ ...OVER_FRIDGE, kitchenSettings: { handle: "push" } })],
      KITCHEN_L_BODY_CATALOG,
    );
    expect(counts.pushToOpen).toBe(1);
  });

  it("the panel offers push and setHandle accepts it", () => {
    const placement: DesignPlacement = {
      ...wallPlacement("wall-lift", OVER_FRIDGE.y0Mm),
      body: {
        buildId: "wall-lift",
        widthMm: 600,
        heightMm: OVER_FRIDGE.heightMm,
      },
    };
    const world = syntheticWorld([placement]);
    const meta = describeSelection({
      records: world.records,
      voids: world.voids,
      catalog: KITCHEN_L_BODY_CATALOG,
      target: { kind: "placement", id: "under-test" },
      kitchenSettings: { handle: "push" },
    });
    expect(meta?.refusesPushToOpen).toBeUndefined();
    const push = setHandle({
      design: world.design,
      catalog: KITCHEN_L_BODY_CATALOG,
      target: { kind: "placement", id: "under-test" },
      handle: "push",
      occurredAt: OCCURRED_AT,
    });
    expect(push.ok).toBe(true);
  });
});
