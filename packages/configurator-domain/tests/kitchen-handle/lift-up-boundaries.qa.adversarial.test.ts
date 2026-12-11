// Adversarial QA for ADR 0195 Amendment A3: the module line (2200 mm) and the three facts that decide whether a
// lift-up may open by push, probed at the millimetre either side of it and over the whole range around it. The line is
// written out here as the literal 2200, not read from the constant under test.
import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import { kindLabel } from "../../src/catalog.js";
import { setHandle } from "../../src/commands/set-appearance.js";
import type { DesignPlacement, Handle } from "../../src/design.js";
import { KITCHEN_L_BODY_CATALOG } from "../../src/fixtures/kitchen-l-design.js";
import { countHardwareMechanisms } from "../../src/hardware-mechanisms.js";
import {
  refusesPushToOpen,
  resolvedHandleOf,
  type KitchenHandleSettings,
} from "../../src/kitchen-handle/kitchen-handle.js";
import {
  isPushToOpen,
  isTopCabinet,
  isTopRowFloorMm,
  risesIntoTheTopRow,
} from "../../src/push-to-open.js";
import { describeSelection } from "../../src/queries/describe-selection.js";
import type { DisplayEntry } from "../../src/queries/design-projection.js";
import { syntheticWorld } from "../support/synthetic-world.js";

const MODULE_LINE_MM = 2200;
const OCCURRED_AT = "2026-12-10T00:00:00.000Z";

const isTopByTheLine = (y0Mm: number, heightMm: number): boolean =>
  y0Mm >= MODULE_LINE_MM || y0Mm + heightMm > MODULE_LINE_MM;

describe("the module line, at the millimetre", () => {
  it.each([
    [2199, false],
    [2200, true],
    [2201, true],
    [0, false],
  ])("a floor at %i mm is on the top row: %s", (y0Mm, expected) => {
    expect(isTopRowFloorMm(y0Mm)).toBe(expected);
  });

  it.each([
    [{ y0Mm: 1500, heightMm: 700 }, false, false],
    [{ y0Mm: 1500, heightMm: 701 }, true, true],
    [{ y0Mm: 1500, heightMm: 699 }, false, false],
    [{ y0Mm: 2199, heightMm: 1 }, false, false],
    [{ y0Mm: 2199, heightMm: 2 }, true, true],
    [{ y0Mm: 2200, heightMm: 400 }, false, true],
    [{ y0Mm: 2200, heightMm: 0 }, false, true],
    [{ y0Mm: 2201, heightMm: 399 }, false, true],
    [{ y0Mm: 0, heightMm: 2200 }, false, false],
    [{ y0Mm: 0, heightMm: 2201 }, true, true],
  ])("%j rises: %s, is a top cabinet: %s", (body, rises, isTop) => {
    expect(risesIntoTheTopRow(body)).toBe(rises);
    expect(isTopCabinet(body)).toBe(isTop);
  });

  it("answers without throwing for values no catalogue gives (negative, zero, NaN, infinite)", () => {
    const odd = [
      -1,
      0,
      Number.NaN,
      Number.POSITIVE_INFINITY,
      Number.NEGATIVE_INFINITY,
    ];
    for (const y0Mm of odd) {
      for (const heightMm of odd) {
        expect(() => isTopCabinet({ y0Mm, heightMm })).not.toThrow();
        expect(typeof risesIntoTheTopRow({ y0Mm, heightMm })).toBe("boolean");
      }
    }
  });

  it("holds over every floor and height around the line: the three predicates stay one rule", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 0, max: 3000 }),
        fc.integer({ min: 0, max: 3000 }),
        (y0Mm, heightMm) => {
          const body = { y0Mm, heightMm };
          expect(isTopCabinet(body)).toBe(isTopByTheLine(y0Mm, heightMm));
          // A body is on the top row or rises into it, never both.
          expect(isTopRowFloorMm(y0Mm) && risesIntoTheTopRow(body)).toBe(false);
          expect(isTopCabinet(body)).toBe(
            isTopRowFloorMm(y0Mm) || risesIntoTheTopRow(body),
          );
        },
      ),
      { numRuns: 500 },
    );
  });
});

describe("refusesPushToOpen is a lift-up below the line that does not rise into it: the whole truth table", () => {
  const BOOLEANS = [false, true] as const;

  for (const isTopRow of BOOLEANS) {
    for (const opensOnALift of BOOLEANS) {
      for (const rises of BOOLEANS) {
        const expected = opensOnALift && !isTopRow && !rises;
        it(`top row ${String(isTopRow)}, on a lift ${String(opensOnALift)}, rises ${String(rises)} -> refuses ${String(expected)}`, () => {
          expect(
            refusesPushToOpen({
              isTopRow,
              opensOnALift,
              risesIntoTheTopRow: rises,
            }),
          ).toBe(expected);
        });
      }
    }
  }

  it("absent facts read as false: a body that declares nothing is never refused", () => {
    expect(refusesPushToOpen({ isTopRow: false })).toBe(false);
    expect(
      refusesPushToOpen({ isTopRow: false, risesIntoTheTopRow: false }),
    ).toBe(false);
  });
});

const HANDLES: readonly (Handle | undefined)[] = [
  undefined,
  "steel",
  "black",
  "push",
];
const anyHandle = fc.constantFrom(...HANDLES);
const anyKitchen = fc.record(
  {
    handle: fc.constantFrom<Handle>("steel", "black", "push"),
    topRowHandle: fc.constantFrom<Handle>("steel", "black", "push"),
  },
  { requiredKeys: [] },
) as fc.Arbitrary<KitchenHandleSettings>;

describe("the handle a lift-up wears: the next in line when its push is refused", () => {
  const BELOW_THE_LINE = {
    isTopRow: false,
    opensOnALift: true,
    risesIntoTheTopRow: false,
  } as const;

  it("never push below the line, whoever asked for it", () => {
    fc.assert(
      fc.property(anyHandle, anyKitchen, (ownHandle, kitchenSettings) => {
        const worn = resolvedHandleOf({
          ownHandle,
          kitchenSettings,
          canHandle: true,
          ...BELOW_THE_LINE,
        });
        expect(worn).toBeDefined();
        expect(worn).not.toBe("push");
      }),
    );
  });

  it("a refused push gives way to exactly what the cabinet would wear with no choice of its own", () => {
    fc.assert(
      fc.property(anyKitchen, (kitchenSettings) => {
        const asked = resolvedHandleOf({
          ownHandle: "push",
          kitchenSettings,
          canHandle: true,
          ...BELOW_THE_LINE,
        });
        const none = resolvedHandleOf({
          ownHandle: undefined,
          kitchenSettings,
          canHandle: true,
          ...BELOW_THE_LINE,
        });
        expect(asked).toBe(none);
      }),
    );
  });

  it("its own bar stands, push or not, wherever it stands", () => {
    fc.assert(
      fc.property(
        fc.constantFrom<Handle>("steel", "black"),
        anyKitchen,
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        (ownHandle, kitchenSettings, isTopRow, opensOnALift, rises) => {
          expect(
            resolvedHandleOf({
              ownHandle,
              kitchenSettings,
              canHandle: true,
              isTopRow,
              opensOnALift,
              risesIntoTheTopRow: rises,
            }),
          ).toBe(ownHandle);
        },
      ),
    );
  });

  it("a top cabinet's lift keeps the push it recorded, and the one the kitchen's top row gives", () => {
    for (const facts of [
      { isTopRow: true, opensOnALift: true, risesIntoTheTopRow: false },
      { isTopRow: false, opensOnALift: true, risesIntoTheTopRow: true },
    ]) {
      expect(
        resolvedHandleOf({
          ownHandle: "push",
          kitchenSettings: {},
          canHandle: true,
          ...facts,
        }),
      ).toBe("push");
    }
    expect(
      resolvedHandleOf({
        ownHandle: undefined,
        kitchenSettings: { topRowHandle: "push" },
        canHandle: true,
        isTopRow: true,
        opensOnALift: true,
        risesIntoTheTopRow: false,
      }),
    ).toBe("push");
  });

  it("a cabinet that is not on a lift resolves exactly as it did before the amendment, wherever it stands", () => {
    fc.assert(
      fc.property(
        anyHandle,
        anyKitchen,
        fc.boolean(),
        fc.boolean(),
        (ownHandle, kitchenSettings, isTopRow, rises) => {
          const withTheFacts = resolvedHandleOf({
            ownHandle,
            kitchenSettings,
            canHandle: true,
            isTopRow,
            opensOnALift: false,
            risesIntoTheTopRow: rises,
          });
          const withoutThem = resolvedHandleOf({
            ownHandle,
            kitchenSettings,
            canHandle: true,
            isTopRow,
          });
          expect(withTheFacts).toBe(withoutThem);
        },
      ),
    );
  });

  it("a body that takes no handle wears none, lift-up or not", () => {
    fc.assert(
      fc.property(
        anyHandle,
        anyKitchen,
        fc.boolean(),
        fc.boolean(),
        fc.boolean(),
        (ownHandle, kitchenSettings, isTopRow, opensOnALift, rises) => {
          expect(
            resolvedHandleOf({
              ownHandle,
              kitchenSettings,
              canHandle: false,
              isTopRow,
              opensOnALift,
              risesIntoTheTopRow: rises,
            }),
          ).toBeUndefined();
        },
      ),
    );
  });
});

describe("every reader agrees at the line: price, panel, command (A3: one rule read by all)", () => {
  const liftPlacement = (y0Mm: number, heightMm: number): DesignPlacement => ({
    id: "under-test",
    wall: "A",
    alongMm: 1000,
    y0Mm,
    body: { buildId: "wall-lift", widthMm: 600, heightMm },
  });

  const liftEntry = (y0Mm: number, heightMm: number): DisplayEntry => ({
    placementId: "under-test",
    label: kindLabel("under_test"),
    wall: "A",
    band: "wall",
    rawBand: "wall",
    alongMm: 0,
    y0Mm,
    widthMm: 600,
    heightMm,
    kitchenSettings: { handle: "push" },
    buildId: "wall-lift",
  });

  const askedForPush = (y0Mm: number, heightMm: number) => {
    const world = syntheticWorld([liftPlacement(y0Mm, heightMm)]);
    return setHandle({
      design: world.design,
      catalog: KITCHEN_L_BODY_CATALOG,
      target: { kind: "placement", id: "under-test" },
      handle: "push",
      occurredAt: OCCURRED_AT,
    });
  };

  const panelMarksRefusal = (y0Mm: number, heightMm: number) => {
    const world = syntheticWorld([liftPlacement(y0Mm, heightMm)]);
    const meta = describeSelection({
      records: world.records,
      voids: world.voids,
      catalog: KITCHEN_L_BODY_CATALOG,
      target: { kind: "placement", id: "under-test" },
      kitchenSettings: { handle: "push" },
    });
    return meta?.refusesPushToOpen === true;
  };

  it.each([
    [1500, 700],
    [1500, 701],
    [1500, 699],
    [1499, 701],
    [1499, 702],
    [2200, 400],
    [2201, 399],
    [1850, 750],
    [0, 820],
  ])(
    "a wall-lift at y0 %i, h %i: command, panel and latch count say the same",
    (y0Mm, heightMm) => {
      const refused = !isTopByTheLine(y0Mm, heightMm);

      const command = askedForPush(y0Mm, heightMm);
      const latches = countHardwareMechanisms(
        [liftEntry(y0Mm, heightMm)],
        KITCHEN_L_BODY_CATALOG,
      );

      expect(panelMarksRefusal(y0Mm, heightMm)).toBe(refused);
      expect(command.ok).toBe(!refused);
      if (!command.ok)
        expect(command.reason.code).toBe("PUSH_TO_OPEN_NOT_ON_A_LIFT");
      expect(latches.pushToOpen).toBe(refused ? 0 : 1);
      expect(latches.lifts).toBe(1);
    },
  );

  it("the same push on a hinged wall cabinet is accepted at every one of those heights (no over-reach)", () => {
    for (const [y0Mm, heightMm] of [
      [1500, 700],
      [1500, 701],
      [2199, 1],
      [2200, 400],
    ] as const) {
      const world = syntheticWorld([
        {
          id: "under-test",
          wall: "A",
          alongMm: 1000,
          y0Mm,
          body: { buildId: "wall-cabinet", widthMm: 600, heightMm },
        },
      ]);
      const outcome = setHandle({
        design: world.design,
        catalog: KITCHEN_L_BODY_CATALOG,
        target: { kind: "placement", id: "under-test" },
        handle: "push",
        occurredAt: OCCURRED_AT,
      });
      expect(outcome.ok).toBe(true);
    }
  });

  it("holds over every floor and height around the line", () => {
    fc.assert(
      fc.property(
        fc.integer({ min: 1400, max: 2300 }),
        fc.integer({ min: 300, max: 1000 }),
        (y0Mm, heightMm) => {
          const refused = !isTopByTheLine(y0Mm, heightMm);
          expect(
            isPushToOpen({
              y0Mm,
              recordedHandle: undefined,
              kitchenSettings: { handle: "push", topRowHandle: "push" },
              canHandle: true,
              opensOnALift: true,
              risesIntoTheTopRow: risesIntoTheTopRow({ y0Mm, heightMm }),
            }),
          ).toBe(!refused);
        },
      ),
      { numRuns: 300 },
    );
  });
});
