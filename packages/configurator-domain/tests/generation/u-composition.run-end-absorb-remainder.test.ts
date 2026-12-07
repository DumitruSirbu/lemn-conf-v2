// A U's plan after the run-end absorb and the fill, wall by wall, against an oracle that shares neither's code. The
// remainder a plan leaves on a wall is one of three things, and which one is decided by the composer's own plan and
// the catalogue, not by the plan under test: a remainder at the floor is filled whole (ADR 0167 D1); one under it is
// spent by exactly the body that can take it, and widens that body by exactly that much (Amendment C); and one that no
// body can take stays as the composer left it. `u-composition.wall-a-remainder.test.ts` keeps a conservation identity
// for the same plans, which holds for any consistently kept plan; this file says which plan is the right one.
import { fc } from "@fast-check/vitest";
import { describe, expect, it } from "vitest";

import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  KITCHEN_L_DESIGN,
  type DesignWall,
  type UKitchenCompositionPlan,
} from "../../src/index.js";
import { uRoomsAtDepth } from "../support/approved-room-arbitraries.js";
import { expectedVerdictOf } from "../support/run-end-absorb-oracle.js";
import {
  FILL_FLOOR_MM,
  filledPlanFor,
  planFor,
} from "../support/u-plan-fixtures.js";

const CATALOG = buildKitchenLBodyCatalog(cabinetDepthMmOf(KITCHEN_L_DESIGN));
const FILL_BUILD_ID = "base-cabinet";

function basesOn(plan: UKitchenCompositionPlan, wall: DesignWall) {
  return plan.bases
    .filter((base) => base.wall === wall)
    .sort((first, second) => first.startMm - second.startMm);
}

describe("each wall's remainder in a U's plan goes where the oracle says", () => {
  it("is filled whole at or above the floor, spent by the nearest body that can take it below the floor, and otherwise left", () => {
    const seen = { filled: 0, absorbed: 0, bare: 0 };

    fc.assert(
      fc.property(uRoomsAtDepth, ({ room }) => {
        const composed = planFor(room);
        if (!composed.minimumMet) return;
        const filled = filledPlanFor(room);

        for (const wall of ["A", "B", "C"] as const) {
          const bareMm = composed.remainderMm[wall];
          const label = `${JSON.stringify(room)} wall ${wall}`;
          const before = basesOn(composed, wall);
          const after = basesOn(filled, wall);
          if (bareMm <= 0) {
            expect(filled.remainderMm[wall], label).toBe(0);
            expect(after, label).toStrictEqual(before);
          } else if (bareMm >= FILL_FLOOR_MM) {
            const added = after.filter(
              (base) => !before.some((original) => original.id === base.id),
            );
            expect(
              added.map(({ buildId, widthMm }) => ({ buildId, widthMm })),
              label,
            ).toStrictEqual([{ buildId: FILL_BUILD_ID, widthMm: bareMm }]);
            expect(filled.remainderMm[wall], label).toBe(0);
            seen.filled += 1;
          } else {
            const verdict = expectedVerdictOf({
              bodies: before,
              remainderMm: bareMm,
              plan: composed,
              definitionOf: (id) => CATALOG.get(id),
            });
            if (verdict.kind === "absorbed") {
              const widened = after.find((base) => base.id === verdict.bodyId);
              const original = before.find(
                (base) => base.id === verdict.bodyId,
              );
              expect(widened?.widthMm, label).toBe(
                (original?.widthMm ?? 0) + bareMm,
              );
              expect(filled.remainderMm[wall], label).toBe(0);
              seen.absorbed += 1;
            } else {
              expect(after, label).toStrictEqual(before);
              expect(filled.remainderMm[wall], label).toBe(bareMm);
              seen.bare += 1;
            }
          }
        }
      }),
      { seed: 20_261_215, numRuns: 400 },
    );

    expect(seen.filled).toBeGreaterThan(20);
    expect(seen.absorbed).toBeGreaterThan(20);
    expect(seen.bare).toBeGreaterThan(20);
  });
});
