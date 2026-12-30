import fc from "fast-check";
import { describe, expect, it } from "vitest";

import {
  CAPABILITIES,
  type Capability,
} from "../../src/account/capabilities.js";
import {
  gettingStartedStepsOf,
  isEligibleForGettingStarted,
  mayReadGettingStarted,
  type AdminOrganizationKind,
  type DeploymentValueFlags,
} from "../../src/organization-admin/index.js";

const KINDS: readonly AdminOrganizationKind[] = ["manufacturer", "consumer"];
const BOOLEANS = [false, true] as const;
const EVERY_FLAG_SET: readonly DeploymentValueFlags[] = BOOLEANS.flatMap(
  (usesDeploymentNotificationAddress) =>
    BOOLEANS.flatMap((usesDeploymentShopPhone) =>
      BOOLEANS.map((usesDeploymentOrigin) => ({
        usesDeploymentNotificationAddress,
        usesDeploymentShopPhone,
        usesDeploymentOrigin,
      })),
    ),
);
const REQUIRED: readonly Capability[] = [
  "price.edit",
  "preset.create",
  "preset.manage",
];
const SHARE_LINK = "https://workshop.example/ro";
const LARGEST_SWEPT = 1_000_000;

function facts(activePriceSequence: number, hasPublishedPreset = false) {
  return { activePriceSequence, hasPublishedPreset, shareLink: SHARE_LINK };
}

describe("isEligibleForGettingStarted", () => {
  it("is a manufacturer's holder of all three capabilities with no deployment value, and nobody else", () => {
    let eligible = 0;
    let refused = 0;
    fc.assert(
      fc.property(
        fc.oneof(
          fc.constant([...CAPABILITIES]),
          fc.subarray([...CAPABILITIES]),
        ),
        fc.constantFrom(...KINDS),
        fc.constantFrom(...EVERY_FLAG_SET),
        (capabilities, kind, flags) => {
          const expected =
            kind === "manufacturer" &&
            REQUIRED.every((required) => capabilities.includes(required)) &&
            Object.values(flags).every((flag) => flag === false);
          if (expected) eligible += 1;
          else refused += 1;

          expect(
            isEligibleForGettingStarted({ kind, capabilities }, flags),
          ).toBe(expected);
        },
      ),
      { numRuns: 2_000 },
    );
    expect(eligible).toBeGreaterThan(20);
    expect(refused).toBeGreaterThan(20);
  });

  it.each(EVERY_FLAG_SET)(
    "judges an administrator of a manufacturer by %o",
    (flags) => {
      expect(
        isEligibleForGettingStarted(
          { kind: "manufacturer", capabilities: CAPABILITIES },
          flags,
        ),
      ).toBe(Object.values(flags).every((flag) => flag === false));
    },
  );
});

describe("mayReadGettingStarted", () => {
  it.each([
    ["manufacturer", REQUIRED, true],
    ["manufacturer", [], false],
    ["manufacturer", ["design.read.any"], false],
    ["manufacturer", ["preset.create", "preset.manage"], false],
    ["manufacturer", ["price.edit", "preset.manage"], false],
    ["manufacturer", ["price.edit", "preset.create"], false],
    ["consumer", REQUIRED, false],
  ] as const)("answers a %s holding %o with %s", (kind, capabilities, may) => {
    expect(mayReadGettingStarted({ kind, capabilities })).toBe(may);
  });
});

describe("gettingStartedStepsOf", () => {
  it.each([
    [1, false, 0, ["prices", "preset", "share"]],
    [1, true, 0, ["prices", "share"]],
    [1, false, 1, ["prices", "preset"]],
    [2, false, 0, ["preset", "share"]],
    [2, false, 1, ["preset"]],
    [2, true, 1, []],
  ] as const)(
    "opens, at price version %i, a published preset %s and %i sent kitchens, %o",
    (sequence, hasPublishedPreset, sentKitchenTotal, steps) => {
      expect(
        gettingStartedStepsOf({
          facts: facts(sequence, hasPublishedPreset),
          sentKitchenTotal,
        }),
      ).toEqual(steps);
    },
  );

  it("opens prices below version 2 and share at no sent kitchen, over the swept ranges", () => {
    const sequences = fc.oneof(
      fc.constantFrom(1, 2),
      fc.integer({ min: 1, max: LARGEST_SWEPT }),
    );
    const totals = fc.oneof(
      fc.constantFrom(0, 1),
      fc.integer({ min: 0, max: LARGEST_SWEPT }),
    );
    const drawn = { prices: 0, share: 0, neither: 0 };
    fc.assert(
      fc.property(sequences, totals, (sequence, sentKitchenTotal) => {
        const steps = gettingStartedStepsOf({
          facts: facts(sequence, true),
          sentKitchenTotal,
        });
        if (steps.includes("prices")) drawn.prices += 1;
        if (steps.includes("share")) drawn.share += 1;
        if (steps.length === 0) drawn.neither += 1;

        expect(steps.includes("prices")).toBe(sequence < 2);
        expect(steps.includes("share")).toBe(sentKitchenTotal === 0);
      }),
      { numRuns: 1_000 },
    );
    expect(Math.min(...Object.values(drawn))).toBeGreaterThan(20);
  });

  it.each([
    ["the server's facts", { facts: undefined, sentKitchenTotal: 0 }],
    ["the list's total", { facts: facts(1), sentKitchenTotal: undefined }],
  ])("opens nothing without %s", (_missing, progress) => {
    expect(gettingStartedStepsOf(progress)).toEqual([]);
  });
});
