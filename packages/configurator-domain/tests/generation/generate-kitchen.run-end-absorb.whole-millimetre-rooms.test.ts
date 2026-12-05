// ADR 0167 Amendment C over rooms entered to the millimetre, odd spans included: the remainder a body takes is not
// always the 100 mm the 100 mm grid leaves. Each family walks one wall a millimetre at a time, so every even
// remainder under the fill floor is met (a shell trims an odd span by 1 mm). For each absorbed end it asks only what
// no other file does: the body grew by exactly the remainder and stayed at or under the ceiling, the run ends
// flush, every planned body was built where the plan says, and the design is sound and reloads to itself.
import { describe, expect, it, vi } from "vitest";

import {
  fatalDesignValidationIssues,
  findOverflowingPlacementIds,
  replayGenerationLog,
  validateDesignForCatalog,
  type DesignRoom,
} from "../../src/index.js";
import { COMPOSITION_WIDTH_LIMIT_MM } from "../../src/generation/leftover-rule.js";
import { withoutTheRunEndAbsorb } from "../support/before-adr-0167-free-end-fill.js";
import { createFakeProbeFactory } from "../support/fake-probe.js";
import { overlappingFramePairs } from "../support/frame-overlap-pairs.js";
import {
  expectReloadEqualsHeld,
  openingsOverBodies,
} from "../support/move-room-worlds.js";
import { loadedWorld } from "../support/move-world.js";
import {
  absorbedEndsOf,
  catalogAt,
  generateAt,
  lastEndMm,
  placementOfStep,
  plannedOn,
  remainderOn,
  spanOfPlacement,
  type Kitchen,
  type RoomAtDepth,
} from "../support/run-end-absorb-kitchens.js";

vi.mock("../../src/generation/run-end-absorb.js", async (importOriginal) => {
  const { withTheRunEndAbsorbSwitchable } = await import(
    "../support/before-adr-0167-free-end-fill.js"
  );
  return withTheRunEndAbsorbSwitchable(await importOriginal());
});

const HEIGHT_MM = 2600;

interface Family {
  readonly name: string;
  readonly cabinetDepthMm: number;
  /** The first and the last wall length of the sweep, in whole millimetres. */
  readonly fromMm: number;
  readonly untilMm: number;
  readonly roomAt: (swept: number) => DesignRoom;
  /** Fewest distinct remainders the sweep must have absorbed, so a sweep that meets nothing cannot pass. */
  readonly minDistinctRemainders: number;
}

const FAMILIES: readonly Family[] = [
  {
    name: "an L's wall A",
    cabinetDepthMm: 600,
    fromMm: 2000,
    untilMm: 2400,
    roomAt: (widthMm) => ({
      shape: "L",
      widthMm,
      depthMm: 2400,
      heightMm: HEIGHT_MM,
    }),
    minDistinctRemainders: 90,
  },
  {
    name: "a right-hand L's wall A at the deeper depth",
    cabinetDepthMm: 700,
    fromMm: 2000,
    untilMm: 2400,
    roomAt: (widthMm) => ({
      shape: "L",
      widthMm,
      depthMm: 2400,
      heightMm: HEIGHT_MM,
      cornerDirection: "right",
    }),
    minDistinctRemainders: 90,
  },
  {
    name: "an L's wall B",
    cabinetDepthMm: 700,
    fromMm: 2900,
    untilMm: 3300,
    roomAt: (depthMm) => ({
      shape: "L",
      widthMm: 2600,
      depthMm,
      heightMm: HEIGHT_MM,
    }),
    minDistinctRemainders: 80,
  },
  {
    name: "a straight run",
    cabinetDepthMm: 600,
    fromMm: 1200,
    untilMm: 1600,
    roomAt: (widthMm) => ({
      shape: "linear",
      widthMm,
      depthMm: 3400,
      heightMm: HEIGHT_MM,
    }),
    minDistinctRemainders: 90,
  },
  {
    name: "a U's wall A",
    cabinetDepthMm: 600,
    fromMm: 3000,
    untilMm: 3400,
    roomAt: (widthMm) => ({
      shape: "U",
      widthMm,
      depthMm: 2400,
      wallCMm: 2400,
      heightMm: HEIGHT_MM,
    }),
    minDistinctRemainders: 90,
  },
  {
    name: "a large U's wall A",
    cabinetDepthMm: 700,
    fromMm: 4100,
    untilMm: 4300,
    roomAt: (widthMm) => ({
      shape: "U",
      widthMm,
      depthMm: 4200,
      wallCMm: 4200,
      heightMm: HEIGHT_MM,
    }),
    minDistinctRemainders: 45,
  },
];

describe.each(FAMILIES)(
  "$name, walked a millimetre at a time",
  ({ cabinetDepthMm, fromMm, untilMm, roomAt, minDistinctRemainders }) => {
    it("absorbs every remainder it meets exactly, flush, and leaves a sound kitchen that reloads to itself", () => {
      const remainders = new Set<number>();
      let absorbedFromAnOddRoom = 0;

      for (let swept = fromMm; swept < untilMm; swept += 1) {
        const room = roomAt(swept);
        const at: RoomAtDepth = { room, cabinetDepthMm };
        const live = generateAt(at);
        const baseline = withoutTheRunEndAbsorb(() => generateAt(at));

        expect(live.ok, JSON.stringify(room)).toBe(baseline.ok);
        if (!live.ok || !baseline.ok) continue;
        for (const end of absorbedEndsOf(live)) {
          remainders.add(end.remainderMm);
          if (swept % 2 === 1) absorbedFromAnOddRoom += 1;
        }
        expectEveryEndExactAndFlush(live, baseline, at);
        expectASoundKitchen(live, at);
      }

      expect(remainders.size).toBeGreaterThanOrEqual(minDistinctRemainders);
      expect(Math.max(...remainders)).toBeLessThan(200);
      expect(Math.min(...remainders)).toBeGreaterThan(0);
      expect(absorbedFromAnOddRoom).toBeGreaterThan(0);
    });
  },
);

function expectEveryEndExactAndFlush(
  live: Kitchen,
  baseline: Kitchen,
  at: RoomAtDepth,
): void {
  const label = JSON.stringify(at.room);
  for (const end of absorbedEndsOf(live)) {
    const before = plannedOn(baseline, end.wall);
    const after = plannedOn(live, end.wall);
    const absorbing = after.find((base) => base.id === end.absorbedBy);
    const original = before.find((base) => base.id === end.absorbedBy);

    expect(absorbing?.widthMm, label).toBe(
      (original?.widthMm ?? 0) + end.remainderMm,
    );
    expect(Number.isInteger(absorbing?.widthMm), label).toBe(true);
    expect(absorbing?.widthMm ?? 0, label).toBeLessThanOrEqual(
      COMPOSITION_WIDTH_LIMIT_MM,
    );
    expect(absorbing?.startMm, label).toBe(original?.startMm);
    expect(remainderOn(live, end.wall), label).toBe(0);
    expect(lastEndMm(after), label).toBe(lastEndMm(before) + end.remainderMm);
  }
  expectEveryPlannedBodyBuiltWhereThePlanSays(live, label);
}

function expectEveryPlannedBodyBuiltWhereThePlanSays(
  live: Kitchen,
  label: string,
): void {
  for (const planned of live.log.plan.bases) {
    const placement = placementOfStep(live, planned.id);
    expect(placement, `${label} ${planned.id}`).toBeDefined();
    if (placement === undefined) continue;
    expect(placement.wall, `${label} ${planned.id}`).toBe(planned.wall);
    expect(spanOfPlacement(placement), `${label} ${planned.id}`).toStrictEqual([
      planned.startMm,
      planned.endMm,
    ]);
  }
}

function expectASoundKitchen(live: Kitchen, at: RoomAtDepth): void {
  const label = JSON.stringify(at.room);
  const catalog = catalogAt(at.cabinetDepthMm);
  const world = loadedWorld(live.design, catalog);

  expect(
    fatalDesignValidationIssues(validateDesignForCatalog(live.design, catalog)),
    label,
  ).toStrictEqual([]);
  expect(findOverflowingPlacementIds(live.design), label).toStrictEqual([]);
  expect([...overlappingFramePairs(world.records)], label).toStrictEqual([]);
  expect(openingsOverBodies(world), label).toStrictEqual([]);
  expectReloadEqualsHeld(world, label);
  expect(
    replayGenerationLog({ log: live.log, probeAt: createFakeProbeFactory() }),
    label,
  ).toStrictEqual(live.design);
}
