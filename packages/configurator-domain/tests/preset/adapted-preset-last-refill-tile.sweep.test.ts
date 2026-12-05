// An adapted preset's remainder under the fill floor goes into the LAST refill tile of its wall and nowhere else (ADR 0167
// Amendment C, Amendment B item 2; M15 G-Q4). The claim is swept over presets generated for every shape, rooms that are
// longer and shorter on every wall independently, either corner direction, both cabinet depths and several ceilings, and
// judged against the adaptation WITHOUT the absorb: the two designs differ in exactly the tile column the absorb took,
// widened by the bare floor column the absorb-off design left beside it, and in nothing else (ids, order, extents,
// the changes the card declares).
import { fc } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  type Design,
  type DesignWall,
} from "../../src/index.js";
import { derivePlacementRecords } from "../../src/void-engine.js";
import { overlappingFramePairs } from "../support/frame-overlap-pairs.js";
import {
  adaptedBothWays,
  endMmOf,
  expectedAbsorbFrom,
  floorRunsAtDepth,
  designWithoutBodies,
  generatedKitchenOrUndefined,
  startMmOf,
} from "../support/adapted-preset-kitchens.js";
import {
  ADAPTATIONS_BY_SHAPE,
  WALLS_OF,
} from "../support/adapted-preset-rooms.js";

vi.mock("../../src/preset/refill-tile-absorb.js", async (importOriginal) => {
  const { withTheRefillTileAbsorbSwitchable } = await import(
    "../support/preset-refill-absorb-switch.js"
  );
  return withTheRefillTileAbsorbSwitchable(await importOriginal());
});

const SEED = 20_261_205;
const RUNS = 250;

function floorGapsMm(design: Design): ReadonlySet<string> {
  const gaps = new Set<string>();
  for (const wall of ["A", "B", "C"] as const) {
    const spans = [
      ...design.placements
        .filter((member) => member.wall === wall && member.y0Mm === 0)
        .map((member) => ({
          alongMm: member.alongMm,
          widthMm: member.body.widthMm,
        })),
      ...(design.emptyColumns ?? []).filter(
        (entry) => entry.wall === wall && entry.y0Mm === 0,
      ),
    ]
      .map((span) => [startMmOf(span), endMmOf(span)] as const)
      .sort((first, second) => first[0] - second[0]);
    let reachedMm = spans[0]?.[0] ?? 0;
    for (const [fromMm, toMm] of spans) {
      if (fromMm > reachedMm)
        gaps.add(`${wall}:${String(reachedMm)}-${String(fromMm)}`);
      reachedMm = Math.max(reachedMm, toMm);
    }
  }
  return gaps;
}

function framePairsOf(design: Design): ReadonlySet<string> {
  return overlappingFramePairs(
    derivePlacementRecords(
      design,
      buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
    ),
  );
}

describe.each(ADAPTATIONS_BY_SHAPE)(
  "%s: the adapted preset is the absorb-off adaptation with the last refill tile of a wall taking its bare end",
  (_shape, adaptations) => {
    it("differs from the absorb-off adaptation only in the tile columns the oracle names, for every room the window offers", () => {
      let adaptedRooms = 0;
      const takenOn: Record<DesignWall, number> = { A: 0, B: 0, C: 0 };
      fc.assert(
        fc.property(adaptations, ({ presetAt, room }) => {
          const preset = generatedKitchenOrUndefined(
            presetAt.room,
            presetAt.cabinetDepthMm,
          );
          fc.pre(preset !== undefined);
          const { live, off } = adaptedBothWays(preset, room);

          expect(live.ok).toBe(off.ok);
          if (!live.ok || !off.ok) return;
          const expected = expectedAbsorbFrom(preset, room, off);
          expect(live.design).toStrictEqual(expected.design);
          expect(live.changes).toStrictEqual(expected.changes);
          adaptedRooms += 1;
          for (const wall of expected.takenWalls) takenOn[wall] += 1;
        }),
        { seed: SEED, numRuns: RUNS },
      );

      expect(adaptedRooms).toBeGreaterThan(RUNS / 4);
      for (const wall of WALLS_OF[_shape]) {
        expect(
          takenOn[wall],
          `a bare end taken on wall ${wall}`,
        ).toBeGreaterThan(0);
      }
    });

    it("leaves the absorbed tile flush with its wall's run end, and puts no frame into another and no strip between floor columns", () => {
      fc.assert(
        fc.property(adaptations, ({ presetAt, room }) => {
          const preset = generatedKitchenOrUndefined(
            presetAt.room,
            presetAt.cabinetDepthMm,
          );
          fc.pre(preset !== undefined);
          const { live, off } = adaptedBothWays(preset, room);
          if (!live.ok || !off.ok) return;
          const { takenWalls } = expectedAbsorbFrom(preset, room, off);

          for (const wall of takenWalls) {
            const runEndMm =
              floorRunsAtDepth(room, cabinetDepthMmOf(live.design))[wall]
                ?.endMm ?? Number.NaN;
            const reachMm = Math.max(
              ...live.design.placements
                .filter(
                  (member) =>
                    member.wall === wall &&
                    member.y0Mm === 0 &&
                    startMmOf({
                      alongMm: member.alongMm,
                      widthMm: member.body.widthMm,
                    }) < runEndMm,
                )
                .map((member) =>
                  endMmOf({
                    alongMm: member.alongMm,
                    widthMm: member.body.widthMm,
                  }),
                ),
            );
            expect(reachMm).toBeGreaterThanOrEqual(runEndMm - 1);
            expect(reachMm).toBeLessThanOrEqual(runEndMm);
          }
          const offPairs = framePairsOf(off.design);
          expect(
            [...framePairsOf(live.design)].filter(
              (pair) => !offPairs.has(pair),
            ),
          ).toStrictEqual([]);
          const offGaps = floorGapsMm(off.design);
          expect(
            [...floorGapsMm(live.design)].filter((gap) => !offGaps.has(gap)),
          ).toStrictEqual([]);
        }),
        { seed: SEED + 1, numRuns: RUNS },
      );
    });
  },
);

/** The bodies a customer clears from the end of a run: every free end of the preset is then several tiles long. */
const CLEARED_AT_THE_ENDS = [
  "tall-pantry",
  "tall-oven-tower",
  "fridge-free",
  "base-bottle-cargo",
  "base-panbank",
  "base-3drawer",
] as const;

describe.each(ADAPTATIONS_BY_SHAPE)(
  "%s: a preset the customer cleared at its run ends",
  (_shape, adaptations) => {
    it("widens only the last of the several tiles a free end now holds, by the bare end the absorb-off adaptation leaves, and nothing else", () => {
      let lastOfSeveral = 0;

      fc.assert(
        fc.property(adaptations, ({ presetAt, room }) => {
          const generated = generatedKitchenOrUndefined(
            presetAt.room,
            presetAt.cabinetDepthMm,
          );
          fc.pre(generated !== undefined);
          const preset = designWithoutBodies(generated, CLEARED_AT_THE_ENDS);
          const { live, off } = adaptedBothWays(preset, room);

          expect(live.ok).toBe(off.ok);
          if (!live.ok || !off.ok) return;
          const expected = expectedAbsorbFrom(preset, room, off);
          expect(live.design).toStrictEqual(expected.design);
          expect(live.changes).toStrictEqual(expected.changes);
          for (const wall of expected.takenWalls) {
            const tiles = off.design.placements.filter(
              (member) =>
                member.wall === wall &&
                member.y0Mm === 0 &&
                member.body.buildId === "base-cabinet" &&
                member.body.widthMm === 600,
            );
            if (tiles.length > 1) lastOfSeveral += 1;
          }
        }),
        { seed: SEED + 2, numRuns: RUNS },
      );

      expect(lastOfSeveral).toBeGreaterThan(5);
    });
  },
);

describe.each(ADAPTATIONS_BY_SHAPE)(
  "%s: the same preset in the same room",
  (_shape, adaptations) => {
    it("is adapted to the same design and the same changes every time", () => {
      fc.assert(
        fc.property(adaptations, ({ presetAt, room }) => {
          const preset = generatedKitchenOrUndefined(
            presetAt.room,
            presetAt.cabinetDepthMm,
          );
          fc.pre(preset !== undefined);

          expect(adaptedBothWays(preset, room)).toStrictEqual(
            adaptedBothWays(preset, room),
          );
        }),
        { seed: SEED + 3, numRuns: 60 },
      );
    });
  },
);
