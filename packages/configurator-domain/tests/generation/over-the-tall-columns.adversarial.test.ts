// Adversarial pass over ADR 0193, beside the implementer's `over-the-tall-columns.test.ts`: that file sweeps the
// generator at the 600 mm setting and judges the rule's own cases. This one goes where the rule meets something else:
// the second cabinet depth, every ceiling under the line, the corner and the neighbours a new body stands beside, the
// U's back wall at the millimetre its exception switches, the mirrored L, the log's replay and the placement cap.
//
// The oracle for "nothing else changes" is the generator as ADR 0183 left it (`support/before-adr-0193.ts`). The
// geometry oracles (boxes that intersect, a top that floats) are stated here from the placement records alone, and call
// none of the code they judge.
import { fc } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

import {
  buildKitchenLBodyCatalog,
  derivePlacementRecords,
  generateKitchen,
  MAX_PLACEMENTS,
  replayGenerationLog,
  type Design,
  type DesignPlacement,
  type DesignRoom,
  type GenerateKitchenResult,
  type GenerationStep,
} from "../../src/index.js";
import { isAWallBodyOwedOverBody } from "../../src/generation/over-body-policy.js";
import { APPROVED_ROOM_POLICY } from "../../src/room/approved-room-policy.js";
import {
  deriveColumns,
  recomputeVoids,
  type PlacementRecord,
} from "../../src/void-engine.js";
import { ROOM_SHAPES_AT_DEPTH } from "../support/approved-room-arbitraries.js";
import { beforeAdr0193 } from "../support/before-adr-0193.js";
import { createFakeProbeFactory } from "../support/fake-probe.js";
import {
  aboveTheBaseOnWallA,
  hoodsAndTheirTopsOverTheHobsOnWallA,
} from "../support/large-u-wall-a.js";
import { overlappingFramePairs } from "../support/frame-overlap-pairs.js";
import { uWallBoundsOf } from "../support/room-input.js";
import {
  ADAPTATIONS_BY_SHAPE,
  type Adaptation,
} from "../support/adapted-preset-rooms.js";
import {
  adaptTo,
  generatedKitchenOrUndefined,
} from "../support/adapted-preset-kitchens.js";
import { expectOnlyTheTopsDiffer } from "../support/preset-tops.js";
import type { RoomAtDepth } from "../support/run-end-absorb-kitchens.js";

vi.mock("../../src/wall-body-over-it.js", async (importOriginal) => {
  const { withTheColumnDeclarationSwitchable } = await import(
    "../support/before-adr-0193.js"
  );
  return withTheColumnDeclarationSwitchable(await importOriginal());
});

const OCCURRED_AT = "2026-12-06T11:00:00.000Z";
const SEED = 1931;
const RUNS = 120;
const COLUMN_BUILD_IDS: readonly string[] = ["tall-pantry", "tall-oven-tower"];
const FRIDGE_BUILD_ID = "fridge-free";
const OVER_BODY_ROLE = "over-body";
const FRIDGE_STEP_ID = "over-body:fridge";
const COLUMN_TOP_MM = 2200;
const GRID_TOP_MM = 2600;
const HIGHEST_CEILING_MM = 3900;
const LARGE_U_TOTAL_MM = 10_000;
const MM_PER_M = 1000;
const FRAME_EPSILON_M = 1e-6;
const WALL_ROW_FLOOR_M = 1.48;
const SMALLEST_VOID_WORTH_FILLING_M = 0.2;

type Generated = Extract<GenerateKitchenResult, { ok: true }>;

function generateAt({ room, cabinetDepthMm }: RoomAtDepth) {
  return generateKitchen({
    room,
    occurredAt: OCCURRED_AT,
    probeAt: createFakeProbeFactory(),
    newKitchenSettings: { cabinetDepthMm },
  });
}

function composedAt(at: RoomAtDepth): Generated | undefined {
  const result = generateAt(at);
  return result.ok ? result : undefined;
}

function refusalOf(result: GenerateKitchenResult): unknown {
  return result.ok ? undefined : result.reason;
}

function composedOrThrow(at: RoomAtDepth): Generated {
  const result = composedAt(at);
  if (result === undefined)
    throw new Error(`${describeRoom(at)} did not compose`);
  return result;
}

type Outcome =
  | { readonly thrown: false; readonly result: GenerateKitchenResult }
  | { readonly thrown: true; readonly message: string };

/** What a generation did, a throw included: a room the engine throws on must throw the same way before and after. */
function outcomeOf(generate: () => GenerateKitchenResult): Outcome {
  try {
    return { thrown: false, result: generate() };
  } catch (error) {
    return {
      thrown: true,
      message: error instanceof Error ? error.message : String(error),
    };
  }
}

const withTheCeiling = (
  roomsAtDepth: fc.Arbitrary<RoomAtDepth>,
  heightMm: fc.Arbitrary<number>,
): fc.Arbitrary<RoomAtDepth> =>
  fc
    .tuple(roomsAtDepth, heightMm)
    .map(([{ room, cabinetDepthMm }, height]) => ({
      room: { ...room, heightMm: height },
      cabinetDepthMm,
    }));

const anyRoomAtDepth = (
  heightMm: fc.Arbitrary<number>,
): fc.Arbitrary<RoomAtDepth> =>
  withTheCeiling(
    fc.oneof(...ROOM_SHAPES_AT_DEPTH.map(([, arbitrary]) => arbitrary)),
    heightMm,
  );

const CEILING_WITH_A_TOP_MM = fc.integer({
  min: GRID_TOP_MM,
  max: HIGHEST_CEILING_MM,
});
const CEILING_UNDER_THE_LINE_MM = fc.integer({
  min: APPROVED_ROOM_POLICY.heightBounds.minMm,
  max: GRID_TOP_MM - 1,
});

/** Spelled out here, not read from the source predicate the tests judge. */
function isLargeU(room: DesignRoom): boolean {
  return (
    room.shape === "U" &&
    room.widthMm + room.depthMm + (room.wallCMm ?? 0) >= LARGE_U_TOTAL_MM
  );
}

function isColumn(placement: DesignPlacement): boolean {
  return COLUMN_BUILD_IDS.includes(placement.body.buildId);
}

/** The wall cabinets the over-body step placed, the fridge's included. */
function cabinetsOverBodies(result: Generated): readonly DesignPlacement[] {
  const ids = new Set(
    result.log.steps.flatMap((step) =>
      step.role === OVER_BODY_ROLE && step.status === "placed"
        ? [step.placementId]
        : [],
    ),
  );
  return result.design.placements.filter(({ id }) => ids.has(id));
}

function columnStepsOf(
  steps: readonly GenerationStep[],
): readonly GenerationStep[] {
  return steps.filter(
    (step) => step.role === OVER_BODY_ROLE && step.id !== FRIDGE_STEP_ID,
  );
}

function withoutTheColumnSteps(
  steps: readonly GenerationStep[],
): readonly GenerationStep[] {
  const columnSteps = new Set(columnStepsOf(steps));
  return steps.filter((step) => !columnSteps.has(step));
}

/** Whether `whole` holds every element of `part`, in order, with anything between. */
function isASubsequence<T>(part: readonly T[], whole: readonly T[]): boolean {
  let next = 0;
  for (const element of whole) {
    if (
      next < part.length &&
      JSON.stringify(element) === JSON.stringify(part[next])
    ) {
      next += 1;
    }
  }
  return next === part.length;
}

function describeRoom({ room, cabinetDepthMm }: RoomAtDepth): string {
  return `${JSON.stringify(room)} at ${String(cabinetDepthMm)} mm`;
}

describe("one cabinet over every column, at both cabinet depths and every ceiling that has a top row", () => {
  it("stands exactly one wall cabinet of the column's own span and floor over each column, and none that floats", () => {
    const reach = { columns: 0, columnsAtSeven: 0, fridgeCabinets: 0 };
    fc.assert(
      fc.property(anyRoomAtDepth(CEILING_WITH_A_TOP_MM), (at) => {
        const result = composedAt(at);
        if (result === undefined) return;
        const { design } = result;
        const label = describeRoom(at);

        for (const column of design.placements.filter(isColumn)) {
          if (isLargeU(at.room) && column.wall === "A") continue;
          const over = placementsStandingOver(design, column);

          expect(over, label).toHaveLength(1);
          expect(over[0]?.body.buildId, label).toBe("wall-cabinet");
          expect(over[0]?.alongMm, label).toBe(column.alongMm);
          expect(over[0]?.body.widthMm, label).toBe(column.body.widthMm);
          expect(over[0]?.y0Mm, label).toBe(COLUMN_TOP_MM);
          expect(over[0]?.body.heightMm, label).toBe(
            GRID_TOP_MM - COLUMN_TOP_MM,
          );
          reach.columns += 1;
          if (at.cabinetDepthMm === 700) reach.columnsAtSeven += 1;
        }
        const fridge = design.placements.find(
          ({ body }) => body.buildId === FRIDGE_BUILD_ID,
        );
        if (fridge !== undefined) {
          expect(placementsStandingOver(design, fridge), label).toHaveLength(1);
          reach.fridgeCabinets += 1;
        }
        expect(floatingTopsOf(design), label).toEqual([]);
      }),
      { seed: SEED, numRuns: RUNS * 2 },
    );
    expect(reach.columns).toBeGreaterThanOrEqual(80);
    expect(reach.columnsAtSeven).toBeGreaterThanOrEqual(30);
    expect(reach.fridgeCabinets).toBeGreaterThanOrEqual(30);
  });

  it("can fail: the earlier generator's kitchen of the same room leaves its columns bare, and the same check sees it", () => {
    const at: RoomAtDepth = {
      room: { shape: "L", widthMm: 5200, depthMm: 3000, heightMm: 2900 },
      cabinetDepthMm: 600,
    };
    const before = beforeAdr0193(() => composedOrThrow(at));
    const now = composedOrThrow(at);

    expect(before.design.placements.filter(isColumn).length).toBeGreaterThan(2);
    for (const column of before.design.placements.filter(isColumn)) {
      expect(placementsStandingOver(before.design, column)).toEqual([]);
    }
    for (const column of now.design.placements.filter(isColumn)) {
      expect(placementsStandingOver(now.design, column)).toHaveLength(1);
    }
  });

  it("gives every step a unique id, and every over-body step the id of a planned body it is named for", () => {
    fc.assert(
      fc.property(anyRoomAtDepth(CEILING_WITH_A_TOP_MM), (at) => {
        const result = composedAt(at);
        if (result === undefined) return;
        const { steps } = result.log;
        const label = describeRoom(at);

        expect(new Set(steps.map(({ id }) => id)).size, label).toBe(
          steps.length,
        );
        for (const step of steps) {
          if (step.role !== OVER_BODY_ROLE) continue;
          const planned = steps.find(
            ({ id }) => id === step.id.replace("over-body:", ""),
          );
          expect(planned, `${label} ${step.id}`).toBeDefined();
          expect(planned?.role, `${label} ${step.id}`).not.toBe(OVER_BODY_ROLE);
        }
      }),
      { seed: SEED, numRuns: RUNS },
    );
  });

  it("replays the log of every generated kitchen to the same design, at either depth and any ceiling", () => {
    let replayed = 0;
    fc.assert(
      fc.property(
        anyRoomAtDepth(
          fc.integer({
            min: APPROVED_ROOM_POLICY.heightBounds.minMm,
            max: HIGHEST_CEILING_MM,
          }),
        ),
        (at) => {
          const outcome = outcomeOf(() => generateAt(at));
          if (outcome.thrown || !outcome.result.ok) return;

          expect(
            replayGenerationLog({
              log: outcome.result.log,
              probeAt: createFakeProbeFactory(),
            }),
            describeRoom(at),
          ).toStrictEqual(outcome.result.design);
          replayed += 1;
        },
      ),
      { seed: SEED, numRuns: RUNS },
    );
    expect(replayed).toBeGreaterThanOrEqual(60);
  });
});

describe("nothing but the cabinets over the columns changes, at the 700 mm setting as at 600", () => {
  it("keeps every other placement by geometry, and refuses the same rooms for the same reason, at both depths", () => {
    let compared = 0;
    fc.assert(
      fc.property(anyRoomAtDepth(CEILING_WITH_A_TOP_MM), (at) => {
        const now = outcomeOf(() => generateAt(at));
        const before = beforeAdr0193(() => outcomeOf(() => generateAt(at)));
        const label = describeRoom(at);

        expect(now.thrown, label).toBe(before.thrown);
        if (now.thrown || before.thrown) return;
        expect(now.result.ok, label).toBe(before.result.ok);
        if (!now.result.ok || !before.result.ok) {
          expect(refusalOf(now.result), label).toEqual(
            refusalOf(before.result),
          );
          return;
        }
        const added = columnPlacementIds(now.result);

        expect(geometryOf(now.result.design, added), label).toEqual(
          geometryOf(before.result.design, new Set()),
        );
        compared += 1;
      }),
      { seed: SEED, numRuns: RUNS * 2 },
    );
    expect(compared).toBeGreaterThanOrEqual(80);
  });

  it("changes nothing under the 2600 line but the log: only not_placed steps are added, and the design is as it was", () => {
    let withARefusedStep = 0;
    fc.assert(
      fc.property(anyRoomAtDepth(CEILING_UNDER_THE_LINE_MM), (at) => {
        const now = outcomeOf(() => generateAt(at));
        const before = beforeAdr0193(() => outcomeOf(() => generateAt(at)));
        const label = describeRoom(at);

        expect(now.thrown, label).toBe(before.thrown);
        if (now.thrown || before.thrown) {
          expect(now, label).toEqual(before);
          return;
        }
        expect(now.result.ok, label).toBe(before.result.ok);
        if (!now.result.ok || !before.result.ok) {
          expect(refusalOf(now.result), label).toEqual(
            refusalOf(before.result),
          );
          return;
        }
        expect(now.result.design, label).toStrictEqual(before.result.design);
        expect(withoutTheColumnSteps(now.result.log.steps), label).toEqual(
          before.result.log.steps,
        );
        const added = columnStepsOf(now.result.log.steps);
        for (const step of added) {
          expect(step.status, `${label} ${step.id}`).toBe("not_placed");
          if (step.status === "placed") continue;
          // A refused insert is logged with the command that was attempted (the fridge's step does the same); a
          // missing opening attempts nothing.
          expect(step.commands.length, `${label} ${step.id}`).toBe(
            step.reason.code === "NO_OPENING" ? 0 : 1,
          );
        }
        expect(
          isASubsequence(before.result.log.commands, now.result.log.commands),
          label,
        ).toBe(true);
        expect(now.result.log.commands.length, label).toBe(
          before.result.log.commands.length +
            added.reduce((sum, step) => sum + step.commands.length, 0),
        );
        if (added.length > 0) withARefusedStep += 1;
      }),
      { seed: SEED, numRuns: RUNS * 2 },
    );
    expect(withARefusedStep).toBeGreaterThanOrEqual(20);
  });

  it("moves from no opening to too short to placed as the ceiling rises, and is placed from 2600 exactly", () => {
    const RANK: Readonly<Record<string, number>> = {
      NO_OPENING: 0,
      OPENING_TOO_SHORT: 1,
      placed: 2,
    };
    const codes: { readonly heightMm: number; readonly code: string }[] = [];
    for (
      let heightMm = APPROVED_ROOM_POLICY.heightBounds.minMm;
      heightMm <= HIGHEST_CEILING_MM;
      heightMm += 1
    ) {
      const outcome = outcomeOf(() =>
        generateAt({
          room: { shape: "L", widthMm: 4100, depthMm: 3300, heightMm },
          cabinetDepthMm: 600,
        }),
      );
      if (outcome.thrown || !outcome.result.ok) continue;
      const steps = columnStepsOf(outcome.result.log.steps);
      const distinct = new Set(
        steps.map((step) =>
          step.status === "placed" ? "placed" : step.reason.code,
        ),
      );
      expect(distinct.size, String(heightMm)).toBe(1);
      codes.push({ heightMm, code: [...distinct].join("") });
    }

    expect(codes.length).toBeGreaterThan(1000);
    for (const [index, { heightMm, code }] of codes.entries()) {
      expect(RANK[code], `${String(heightMm)} ${code}`).toBeDefined();
      expect(RANK[code] ?? -1, String(heightMm)).toBeGreaterThanOrEqual(
        RANK[codes[index - 1]?.code ?? "NO_OPENING"] ?? 0,
      );
    }
    expect(codes.find(({ code }) => code === "placed")?.heightMm).toBe(
      GRID_TOP_MM,
    );
    expect(
      codes.find(({ heightMm }) => heightMm === GRID_TOP_MM - 1)?.code,
    ).toBe("OPENING_TOO_SHORT");
  });
});

describe("a new cabinet stands clear of everything beside it, at the corner and at its neighbours", () => {
  it("intersects no other body, on its wall or across the corner, in every generated room and both L hands", () => {
    const reach = { newCabinets: 0, besideATop: 0, besideTheFridgeCabinet: 0 };
    fc.assert(
      fc.property(anyRoomAtDepth(CEILING_WITH_A_TOP_MM), (at) => {
        const result = composedAt(at);
        if (result === undefined) return;
        const label = describeRoom(at);
        const records = derivePlacementRecords(
          result.design,
          buildKitchenLBodyCatalog(at.cabinetDepthMm),
        );
        const added = cabinetsOverBodies(result).map(({ id }) => id);

        expect(boxCollisionsInvolving(records, new Set(added)), label).toEqual(
          [],
        );
        reach.newCabinets += added.length;
        reach.besideATop += countBesideATop(records, added);
        reach.besideTheFridgeCabinet += countBesideTheFridgeCabinet(
          result,
          records,
        );
      }),
      { seed: SEED, numRuns: RUNS * 2 },
    );
    expect(reach.newCabinets).toBeGreaterThanOrEqual(150);
    expect(reach.besideATop).toBeGreaterThanOrEqual(1);
    expect(reach.besideTheFridgeCabinet).toBeGreaterThanOrEqual(1);
  });

  it("holds as many overlapping frame pairs on a wall as the earlier generator's kitchen held", () => {
    fc.assert(
      fc.property(anyRoomAtDepth(CEILING_WITH_A_TOP_MM), (at) => {
        const now = composedAt(at);
        const before = beforeAdr0193(() => composedAt(at));
        if (now === undefined || before === undefined) return;
        const catalog = buildKitchenLBodyCatalog(at.cabinetDepthMm);

        expect(
          overlappingFramePairs(derivePlacementRecords(now.design, catalog))
            .size,
          describeRoom(at),
        ).toBe(
          overlappingFramePairs(derivePlacementRecords(before.design, catalog))
            .size,
        );
      }),
      { seed: SEED, numRuns: RUNS },
    );
  });

  it("can fail: the box test finds two bodies built to overlap, along a wall and across a corner", () => {
    const along = recordAt("a", { wall: "A", x: 1, z: 0.3, ry: 0 });
    const alsoAlong = recordAt("b", { wall: "A", x: 1.2, z: 0.3, ry: 0 });
    const acrossTheCorner = recordAt("c", {
      wall: "B",
      x: 0.3,
      z: 0.6,
      ry: Math.PI / 2,
    });
    const cornerNeighbour = recordAt("d", { wall: "A", x: 0.3, z: 0.3, ry: 0 });
    const clear = recordAt("e", { wall: "A", x: 3, z: 0.3, ry: 0 });

    expect(boxCollisionsInvolving([along, alsoAlong], new Set(["a"]))).toEqual([
      "a & b",
    ]);
    expect(
      boxCollisionsInvolving(
        [acrossTheCorner, cornerNeighbour],
        new Set(["c"]),
      ),
    ).toEqual(["c & d"]);
    expect(boxCollisionsInvolving([along, clear], new Set(["a"]))).toEqual([]);
  });
});

describe("a U's back wall keeps its exception at the millimetre it switches, in generated rooms", () => {
  const BOUNDS = uWallBoundsOf(APPROVED_ROOM_POLICY);

  /** U rooms of exactly this total of entered walls, every wall inside the approved bounds, at either depth. */
  const uRoomsTotalling = (totalMm: number): fc.Arbitrary<RoomAtDepth> =>
    fc
      .tuple(
        fc.integer({ min: BOUNDS.wallA.minMm, max: BOUNDS.wallA.maxMm }),
        fc.integer({ min: BOUNDS.wallB.minMm, max: BOUNDS.wallB.maxMm }),
        fc.constantFrom(600, 700),
        CEILING_WITH_A_TOP_MM,
      )
      .filter(([wallA, wallB]) => {
        const wallC = totalMm - wallA - wallB;
        return wallC >= BOUNDS.wallC.minMm && wallC <= BOUNDS.wallC.maxMm;
      })
      .map(([wallA, wallB, cabinetDepthMm, heightMm]) => ({
        room: {
          shape: "U" as const,
          widthMm: wallA,
          depthMm: wallB,
          wallCMm: totalMm - wallA - wallB,
          heightMm,
        },
        cabinetDepthMm,
      }));

  it.each([10_000, 10_001, 12_000])(
    "leaves wall A's wall and top rows as they were at %i mm, and tops every column on B and C",
    (totalMm) => {
      let columnsOnTheSides = 0;
      fc.assert(
        fc.property(uRoomsTotalling(totalMm), (at) => {
          const now = composedAt(at);
          const before = beforeAdr0193(() => composedAt(at));
          const label = describeRoom(at);
          expect(isLargeU(at.room), label).toBe(true);
          if (now === undefined || before === undefined) return;

          expect(aboveTheBaseOnWallA(now.design), label).toEqual(
            hoodsAndTheirTopsOverTheHobsOnWallA(now.design),
          );
          expect(aboveTheBaseOnWallA(now.design), label).toEqual(
            aboveTheBaseOnWallA(before.design),
          );
          expect(
            isAWallBodyOwedOverBody(
              { wall: "A", buildId: "tall-pantry" },
              {
                room: at.room,
                catalog: buildKitchenLBodyCatalog(at.cabinetDepthMm),
              },
            ),
            `${label}: a pantry built by hand on wall A`,
          ).toBe(false);
          for (const column of now.design.placements.filter(isColumn)) {
            const over = placementsStandingOver(now.design, column);
            if (column.wall === "A") {
              expect(over, label).toEqual([]);
            } else {
              expect(over, label).toHaveLength(1);
              columnsOnTheSides += 1;
            }
          }
        }),
        { seed: SEED, numRuns: RUNS },
      );
      expect(columnsOnTheSides).toBeGreaterThanOrEqual(30);
    },
  );

  // No generated U, small or large, places a tall body on wall A, so the `column.wall === "A"` arm above never runs.
  // Wall A is held by the written-out rows and the hand-built pantry in the first property, and by the witnesses in
  // `over-the-tall-columns.test.ts`; these properties hold on walls B and C.
  it("tops every column of a U one millimetre under the threshold, and moves nothing else on it", () => {
    let rooms = 0;
    fc.assert(
      fc.property(uRoomsTotalling(LARGE_U_TOTAL_MM - 1), (at) => {
        const now = composedAt(at);
        const before = beforeAdr0193(() => composedAt(at));
        const label = describeRoom(at);
        expect(isLargeU(at.room), label).toBe(false);
        if (now === undefined || before === undefined) return;
        rooms += 1;

        for (const column of now.design.placements.filter(isColumn)) {
          expect(
            placementsStandingOver(now.design, column),
            label,
          ).toHaveLength(1);
        }
        expect(floatingTopsOf(now.design), label).toEqual([]);
        expect(geometryOf(now.design, columnPlacementIds(now)), label).toEqual(
          geometryOf(before.design, new Set()),
        );
      }),
      { seed: SEED, numRuns: RUNS },
    );
    expect(rooms).toBeGreaterThanOrEqual(30);
  });
});

describe("the mirrored L", () => {
  it("is topped as the L it mirrors is: the same columns, each with one cabinet, and the same cabinets in all", () => {
    let compared = 0;
    fc.assert(
      fc.property(
        fc.record({
          widthMm: fc.integer({ min: 1800, max: 6000 }),
          depthMm: fc.integer({ min: 1600, max: 6000 }),
          heightMm: CEILING_WITH_A_TOP_MM,
          cabinetDepthMm: fc.constantFrom(600, 700),
        }),
        ({ cabinetDepthMm, ...dimensions }) => {
          const left = composedAt({
            room: { shape: "L", cornerDirection: "left", ...dimensions },
            cabinetDepthMm,
          });
          const right = composedAt({
            room: { shape: "L", cornerDirection: "right", ...dimensions },
            cabinetDepthMm,
          });
          if (left === undefined || right === undefined) return;
          const columnsOf = (result: Generated) =>
            result.design.placements
              .filter(isColumn)
              .map(({ wall, alongMm, body }) =>
                JSON.stringify([wall, alongMm, body.buildId, body.widthMm]),
              )
              .sort();
          const label = JSON.stringify(dimensions);

          expect(columnsOf(right), label).toEqual(columnsOf(left));
          expect(cabinetsOverBodies(right).length, label).toBe(
            cabinetsOverBodies(left).length,
          );
          compared += 1;
        },
      ),
      { seed: SEED, numRuns: RUNS },
    );
    expect(compared).toBeGreaterThanOrEqual(60);
  });
});

describe("no opening of 200 mm or more is left over a full-height body at 2600 and above, in generated rooms", () => {
  it("leaves every wall-level or top-level void over a column explained by a large U's back wall alone", () => {
    let columnsChecked = 0;
    fc.assert(
      fc.property(anyRoomAtDepth(CEILING_WITH_A_TOP_MM), (at) => {
        const result = composedAt(at);
        if (result === undefined) return;
        const records = derivePlacementRecords(
          result.design,
          buildKitchenLBodyCatalog(at.cabinetDepthMm),
        );
        const voids = recomputeVoids(
          records,
          deriveColumns(records, {}, result.design.room),
        );
        const columnRecords = records.filter(({ band }) => band === "column");
        columnsChecked += columnRecords.length;

        for (const opening of voids) {
          if (opening.y0 + opening.h <= WALL_ROW_FLOOR_M) continue;
          if (opening.w < SMALLEST_VOID_WORTH_FILLING_M) continue;
          if (isLargeU(result.design.room) && opening.wall === "A") continue;
          const isOverAColumn = columnRecords.some(
            (column) =>
              column.wall === opening.wall &&
              Math.abs(alongOf(column) - alongOf(opening)) < column.frame.w / 2,
          );

          expect(
            isOverAColumn,
            `${describeRoom(at)}: an opening ${opening.w.toFixed(3)} m wide at ${opening.wall} ${opening.y0.toFixed(2)} m`,
          ).toBe(false);
        }
      }),
      { seed: SEED, numRuns: RUNS },
    );
    expect(columnsChecked).toBeGreaterThanOrEqual(150);
  });
});

describe("the placement cap, at the extremes of the approved U", () => {
  const BOUNDS = uWallBoundsOf(APPROVED_ROOM_POLICY);

  it.each([600, 700])(
    "holds every extreme U at %i mm under the cap, the cabinets over the columns included",
    (cabinetDepthMm) => {
      let largest = 0;
      fc.assert(
        fc.property(
          fc.tuple(
            fc.constantFrom(BOUNDS.wallA.minMm, BOUNDS.wallA.maxMm),
            fc.constantFrom(BOUNDS.wallB.minMm, BOUNDS.wallB.maxMm),
            fc.constantFrom(BOUNDS.wallC.minMm, BOUNDS.wallC.maxMm),
            fc.constantFrom(GRID_TOP_MM, HIGHEST_CEILING_MM),
          ),
          ([widthMm, depthMm, wallCMm, heightMm]) => {
            const result = composedAt({
              room: { shape: "U", widthMm, depthMm, wallCMm, heightMm },
              cabinetDepthMm,
            });
            if (result === undefined) return;
            largest = Math.max(largest, result.design.placements.length);

            expect(result.design.placements.length).toBeLessThan(
              MAX_PLACEMENTS,
            );
          },
        ),
        { seed: SEED, numRuns: 40 },
      );
      expect(largest).toBeGreaterThan(40);
    },
  );
});

/** The placements of the same wall that stand on or above a body's top and overlap it along the wall. */
function placementsStandingOver(
  design: Design,
  body: DesignPlacement,
): readonly DesignPlacement[] {
  const topMm = body.y0Mm + body.body.heightMm;
  return design.placements.filter(
    (other) =>
      other.wall === body.wall &&
      other.y0Mm >= topMm - 1 &&
      other.alongMm - other.body.widthMm / 2 <
        body.alongMm + body.body.widthMm / 2 &&
      other.alongMm + other.body.widthMm / 2 >
        body.alongMm - body.body.widthMm / 2,
  );
}

/** Every body at 2200 or above that no body on its wall carries: a top over nothing. A body is carried where
 *  something on its wall, overlapping it along the wall, ends at its floor. */
function floatingTopsOf(design: Design): readonly string[] {
  return design.placements
    .filter(({ y0Mm }) => y0Mm >= COLUMN_TOP_MM)
    .filter(
      (top) =>
        !design.placements.some(
          (under) =>
            under.wall === top.wall &&
            Math.abs(under.y0Mm + under.body.heightMm - top.y0Mm) <= 1 &&
            under.alongMm - under.body.widthMm / 2 <
              top.alongMm + top.body.widthMm / 2 &&
            under.alongMm + under.body.widthMm / 2 >
              top.alongMm - top.body.widthMm / 2,
        ),
    )
    .map(({ id, wall, alongMm }) => `${id} on ${wall} at ${String(alongMm)}`);
}

function columnPlacementIds(result: Generated): ReadonlySet<string> {
  const columnStepIds = new Set(
    columnStepsOf(result.log.steps).map(({ id }) => id),
  );
  return new Set(
    result.log.steps.flatMap((step) =>
      columnStepIds.has(step.id) && step.status === "placed"
        ? [step.placementId]
        : [],
    ),
  );
}

function geometryOf(
  design: Design,
  excludedIds: ReadonlySet<string>,
): readonly string[] {
  return design.placements
    .filter(({ id }) => !excludedIds.has(id))
    .map(({ wall, alongMm, y0Mm, body }) =>
      JSON.stringify([
        wall,
        alongMm,
        y0Mm,
        body.buildId,
        body.widthMm,
        body.heightMm,
        body.seatDepthMm,
      ]),
    )
    .sort();
}

interface PlanBox {
  readonly id: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minZ: number;
  readonly maxZ: number;
  readonly floorM: number;
  readonly topM: number;
}

/** The box a frame occupies in the room, from its centre, size and a quarter-turn rotation (every wall's `ry` is a
 *  multiple of a right angle, so the box stays axis-aligned and the width and depth swap on a side wall). */
function boxOf(record: PlacementRecord): PlanBox {
  const { frame } = record;
  const isSideways = Math.abs(Math.sin(frame.ry)) > 0.5;
  const halfX = (isSideways ? frame.d : frame.w) / 2;
  const halfZ = (isSideways ? frame.w : frame.d) / 2;
  return {
    id: record.id,
    minX: frame.x - halfX,
    maxX: frame.x + halfX,
    minZ: frame.z - halfZ,
    maxZ: frame.z + halfZ,
    floorM: frame.y0,
    topM: frame.y0 + frame.h,
  };
}

function boxesIntersect(one: PlanBox, other: PlanBox): boolean {
  return (
    Math.min(one.maxX, other.maxX) - Math.max(one.minX, other.minX) >
      FRAME_EPSILON_M &&
    Math.min(one.maxZ, other.maxZ) - Math.max(one.minZ, other.minZ) >
      FRAME_EPSILON_M &&
    Math.min(one.topM, other.topM) - Math.max(one.floorM, other.floorM) >
      FRAME_EPSILON_M
  );
}

/** Each pair `"a & b"` of intersecting boxes where one of the two is among `ids`, on any wall. */
function boxCollisionsInvolving(
  records: readonly PlacementRecord[],
  ids: ReadonlySet<string>,
): readonly string[] {
  const boxes = records.map(boxOf);
  return boxes.flatMap((box, index) =>
    boxes
      .slice(index + 1)
      .filter(
        (other) =>
          (ids.has(box.id) || ids.has(other.id)) && boxesIntersect(box, other),
      )
      .map((other) => `${box.id} & ${other.id}`),
  );
}

function recordAt(
  id: string,
  at: {
    readonly wall: "A" | "B";
    readonly x: number;
    readonly z: number;
    readonly ry: number;
  },
): PlacementRecord {
  return {
    id,
    wall: at.wall,
    frame: { x: at.x, z: at.z, ry: at.ry, y0: 2.2, w: 0.6, h: 0.4, d: 0.56 },
  } as PlacementRecord;
}

/** Where a body or an opening is along its wall, in metres: `x` on wall A, `z` on B and C. */
function alongOf(
  thing:
    | PlacementRecord
    | { readonly wall: string; readonly x: number; readonly z: number },
): number {
  if ("frame" in thing) {
    return thing.wall === "A" ? thing.frame.x : thing.frame.z;
  }
  return thing.wall === "A" ? thing.x : thing.z;
}

function abutAlongTheWall(one: PlacementRecord, other: PlacementRecord) {
  return (
    one.wall === other.wall &&
    Math.abs(
      Math.abs(alongOf(one) - alongOf(other)) -
        (one.frame.w + other.frame.w) / 2,
    ) < FRAME_EPSILON_M
  );
}

/** How many new cabinets have another top-level body abutting them on their wall: a 560 mm deep cabinet beside a
 *  291 mm one over an upper or a hood. */
function countBesideATop(
  records: readonly PlacementRecord[],
  addedIds: readonly string[],
): number {
  return records
    .filter(({ id }) => addedIds.includes(id))
    .filter((added) =>
      records.some(
        (other) =>
          other.id !== added.id &&
          Math.abs(other.frame.y0 - added.frame.y0) < FRAME_EPSILON_M &&
          abutAlongTheWall(added, other),
      ),
    ).length;
}

function countBesideTheFridgeCabinet(
  result: Generated,
  records: readonly PlacementRecord[],
): number {
  const fridgeStep = result.log.steps.find(({ id }) => id === FRIDGE_STEP_ID);
  if (fridgeStep?.status !== "placed") return 0;
  const fridgeCabinet = records.find(({ id }) => id === fridgeStep.placementId);
  if (fridgeCabinet === undefined) return 0;
  return records.filter(
    (other) =>
      other.id !== fridgeCabinet.id &&
      other.frame.y0 >= COLUMN_TOP_MM / MM_PER_M - FRAME_EPSILON_M &&
      abutAlongTheWall(fridgeCabinet, other),
  ).length;
}

// An adapted preset is given the cabinet over a tall column that its author left open (ADR 0193 decision 6), so it
// differs from the answer under the earlier declarations by those cabinets alone: the offer, its changes and every other
// placement are that earlier answer.
describe("a preset adapted to a room is what it was before the columns were topped, but for the cabinets over its columns", () => {
  const presetAndRoom = ({ presetAt, room }: Adaptation) => ({
    presetAt,
    room,
    preset: beforeAdr0193(() =>
      generatedKitchenOrUndefined(presetAt.room, presetAt.cabinetDepthMm),
    ),
  });

  it.each(ADAPTATIONS_BY_SHAPE)(
    "adapts a stored %s preset to a room as the earlier declarations did, but for the cabinets over its tall bodies",
    (_shape, adaptations) => {
      let compared = 0;
      fc.assert(
        fc.property(
          adaptations.map(presetAndRoom),
          ({ preset, room, presetAt }) => {
            if (preset === undefined) return;

            expectOnlyTheTopsDiffer(
              adaptTo(preset, room),
              beforeAdr0193(() => adaptTo(preset, room)),
              describeRoom(presetAt),
            );
            compared += 1;
          },
        ),
        { seed: SEED, numRuns: RUNS },
      );
      expect(compared).toBeGreaterThanOrEqual(30);
    },
  );

  it.each(ADAPTATIONS_BY_SHAPE)(
    "offers a %s preset saved from a kitchen with the cabinets over its columns in every room it offers the topless one",
    (_shape, adaptations) => {
      let bothOffered = 0;
      fc.assert(
        fc.property(adaptations, ({ presetAt, room }) => {
          const topless = beforeAdr0193(() =>
            generatedKitchenOrUndefined(presetAt.room, presetAt.cabinetDepthMm),
          );
          const topped = generatedKitchenOrUndefined(
            presetAt.room,
            presetAt.cabinetDepthMm,
          );
          if (topless === undefined || topped === undefined) return;
          const withoutTops = adaptTo(topless, room);
          const withTops = adaptTo(topped, room);

          expect(
            withTops.ok,
            `${describeRoom(presetAt)} into ${JSON.stringify(room)}`,
          ).toBe(withoutTops.ok);
          if (withoutTops.ok) bothOffered += 1;
        }),
        { seed: SEED, numRuns: RUNS },
      );
      expect(bothOffered).toBeGreaterThanOrEqual(20);
    },
  );
});
