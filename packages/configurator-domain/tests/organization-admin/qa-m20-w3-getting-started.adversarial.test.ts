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
  staffKitchenSegmentsOf,
  staffKitchenVisibilityOf,
  type AdminOrganizationKind,
  type DeploymentValueFlags,
} from "../../src/organization-admin/index.js";
import { STAFF_KITCHEN_SEGMENTS } from "../../src/staff/staff-kitchen-query.js";

const KINDS: readonly AdminOrganizationKind[] = ["manufacturer", "consumer"];
const EVERY_CAPABILITY_SET_COUNT = 2 ** CAPABILITIES.length;
const EVERY_FLAG_MASK_COUNT = 8;

function capabilitySetOf(mask: number): readonly Capability[] {
  return CAPABILITIES.filter((_, index) => (mask & (1 << index)) !== 0);
}

function flagsOf(mask: number): DeploymentValueFlags {
  return {
    usesDeploymentNotificationAddress: (mask & 1) !== 0,
    usesDeploymentShopPhone: (mask & 2) !== 0,
    usesDeploymentOrigin: (mask & 4) !== 0,
  };
}

interface Judgement {
  readonly eligible: number;
  readonly wrong: readonly string[];
}

/** Every capability set against every kind and flag combination, judged by the criterion written out here. */
function judgeEveryViewer(): Judgement {
  const wrong: string[] = [];
  let eligible = 0;
  for (let set = 0; set < EVERY_CAPABILITY_SET_COUNT; set += 1) {
    const capabilities = capabilitySetOf(set);
    const editsPrices = capabilities.includes("price.edit");
    for (const kind of KINDS) {
      const mayRead = kind === "manufacturer" && editsPrices;
      if (mayReadGettingStarted({ kind, capabilities }) !== mayRead) {
        wrong.push(`mayRead ${kind} ${String(set)}`);
      }
      for (let mask = 0; mask < EVERY_FLAG_MASK_COUNT; mask += 1) {
        const expected = mayRead && mask === 0;
        const judged = isEligibleForGettingStarted(
          { kind, capabilities },
          flagsOf(mask),
        );
        if (judged) eligible += 1;
        if (judged !== expected) {
          wrong.push(`eligible ${kind} ${String(set)} ${String(mask)}`);
        }
      }
    }
  }
  return { eligible, wrong: wrong.slice(0, 5) };
}

describe("QA M20 W3 S2: eligibility, exhaustively", () => {
  it("holds over every capability set, both kinds and all eight flag combinations", () => {
    expect(judgeEveryViewer()).toEqual({
      eligible: EVERY_CAPABILITY_SET_COUNT / 2,
      wrong: [],
    });
  });

  it("refuses a kind that is neither, whatever it holds", () => {
    fc.assert(
      fc.property(
        fc.string().filter((kind) => kind !== "manufacturer"),
        (kind) => {
          const viewer = {
            kind: kind as AdminOrganizationKind,
            capabilities: CAPABILITIES,
          };
          expect(mayReadGettingStarted(viewer)).toBe(false);
          expect(isEligibleForGettingStarted(viewer, flagsOf(0))).toBe(false);
        },
      ),
    );
  });
});

describe("QA M20 W3 S2: the open steps", () => {
  const progress = fc.record({
    activePriceSequence: fc.integer({ min: 1, max: 1_000_000 }),
    sentKitchenTotal: fc.integer({ min: 0, max: 1_000_000 }),
  });

  it("keeps the drawing order, repeats no step, changes nothing and answers the same twice", () => {
    fc.assert(
      fc.property(progress, ({ activePriceSequence, sentKitchenTotal }) => {
        const facts = Object.freeze({ activePriceSequence, shareLink: "l" });
        const input = Object.freeze({ facts, sentKitchenTotal });

        const steps = gettingStartedStepsOf(input);

        expect(gettingStartedStepsOf(input)).toEqual(steps);
        expect(steps).toEqual(
          (["prices", "share"] as const).filter((step) => steps.includes(step)),
        );
      }),
    );
  });

  it("only ever closes a step as the organization moves forward", () => {
    fc.assert(
      fc.property(
        progress,
        fc.nat({ max: 3 }),
        fc.nat({ max: 3 }),
        (from, published, sent) => {
          const stepsAt = (sequence: number, total: number) =>
            gettingStartedStepsOf({
              facts: { activePriceSequence: sequence, shareLink: "l" },
              sentKitchenTotal: total,
            });
          const before = stepsAt(
            from.activePriceSequence,
            from.sentKitchenTotal,
          );

          const after = stepsAt(
            from.activePriceSequence + published,
            from.sentKitchenTotal + sent,
          );

          expect(before).toEqual(expect.arrayContaining([...after]));
        },
      ),
    );
  });
});

describe("QA M20 W3 S1: the offered segments fail closed", () => {
  it("offers no drafts to any kind but manufacturer, and leaves the list's own segments as they were", () => {
    fc.assert(
      fc.property(
        fc.string().filter((kind) => kind !== "manufacturer"),
        (kind) => {
          expect(
            staffKitchenSegmentsOf(
              staffKitchenVisibilityOf(kind as AdminOrganizationKind),
            ),
          ).toEqual(["sent", "all"]);
        },
      ),
    );
    expect(STAFF_KITCHEN_SEGMENTS).toEqual(["sent", "drafts", "all"]);
  });
});
