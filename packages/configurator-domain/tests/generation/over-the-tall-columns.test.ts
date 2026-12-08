// ADR 0193: generation hangs one 400 mm wall cabinet over every tall column it places (the oven tower and the pantry;
// the fridge housing is never generated, so the catalogue test in `wall-body-over-it.test.ts` is its only guard), from
// a 2600 mm ceiling up, never above the 2600 line, at the kitchen's own cabinet depth, and never on a large U's back
// wall, which keeps N3 revised 11 / O4 / ADR 0167 D7.
//
// The oracle for "nothing else changes" is the generator as ADR 0183 left it (`support/before-adr-0193.ts`): the
// declaration read as absent on every row that does not build deep, so the columns' attempts are never made.
import { fc } from "@fast-check/vitest";
import { describe, expect, it, vi } from "vitest";

import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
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
import {
  columnBuildDepthMm,
  deepestDeclaredCabinetDepthMm,
} from "../../src/cabinet-depth-rule.js";
import { buildIdsOverAPlannedBase } from "../../src/generation/generate-kitchen.js";
import {
  floorOfTheWallBodyOverBody,
  isAWallBodyOwedOverBody,
  OVER_BODY_ROLE,
} from "../../src/generation/over-body-policy.js";
import { plannedBaseAt } from "../../src/generation/run-layout.js";
import { hasRoomForATopRow } from "../../src/generation/upper-policy.js";
import { beforeAdr0193 } from "../support/before-adr-0193.js";
import { createFakeProbeFactory } from "../support/fake-probe.js";
import {
  aboveTheBaseOnWallA,
  hoodsAndTheirTopsOverTheHobsOnWallA,
} from "../support/large-u-wall-a.js";

vi.mock("../../src/wall-body-over-it.js", async (importOriginal) => {
  const { withTheColumnDeclarationSwitchable } = await import(
    "../support/before-adr-0193.js"
  );
  return withTheColumnDeclarationSwitchable(await importOriginal());
});

const OCCURRED_AT = "2026-12-06T10:00:00.000Z";
const SEED = 193;
const RUNS = 150;
const COLUMN_BUILD_IDS: readonly string[] = ["tall-pantry", "tall-oven-tower"];
const COLUMN_TOP_MM = 2200;
const COLUMN_CABINET_HEIGHT_MM = 400;
const GRID_TOP_MM = 2600;
const LARGE_U_TOTAL_MM = 10_000;
const FRIDGE_STEP_ID = "over-body:fridge";
const SETTINGS_MM = [600, 700] as const;
/** What a wall cabinet's door fronts add to its carcass depth: the frame is the carcass, the build depth the whole. */
const WALL_FRONT_ASSEMBLY_MM = 39;

type Generated = Extract<GenerateKitchenResult, { ok: true }>;

function generate(room: DesignRoom, cabinetDepthMm = 600) {
  return generateKitchen({
    room,
    occurredAt: OCCURRED_AT,
    probeAt: createFakeProbeFactory(),
    newKitchenSettings: { cabinetDepthMm },
  });
}

function generateBefore(room: DesignRoom, cabinetDepthMm = 600) {
  return beforeAdr0193(() => generate(room, cabinetDepthMm));
}

function composedOrSkip(
  room: DesignRoom,
  cabinetDepthMm = 600,
): Generated | undefined {
  const result = generate(room, cabinetDepthMm);
  return result.ok ? result : undefined;
}

function composed(room: DesignRoom, cabinetDepthMm = 600): Generated {
  const result = composedOrSkip(room, cabinetDepthMm);
  if (result === undefined) {
    throw new Error(`${JSON.stringify(room)} did not compose`);
  }
  return result;
}

/** Spelled out here, not read from the source predicate the tests judge: a U whose three entered walls total 10 000 mm. */
function isLargeUWrittenOut(room: DesignRoom): boolean {
  return (
    room.shape === "U" &&
    room.widthMm + room.depthMm + (room.wallCMm ?? 0) >= LARGE_U_TOTAL_MM
  );
}

function columnsOf(
  design: Design,
  room: DesignRoom,
): readonly DesignPlacement[] {
  return design.placements.filter(
    (placement) =>
      COLUMN_BUILD_IDS.includes(placement.body.buildId) &&
      !(isLargeUWrittenOut(room) && placement.wall === "A"),
  );
}

function standingOver(
  design: Design,
  column: DesignPlacement,
): readonly DesignPlacement[] {
  const halfMm = column.body.widthMm / 2;
  return design.placements.filter(
    (other) =>
      other.wall === column.wall &&
      other.y0Mm >= COLUMN_TOP_MM &&
      other.alongMm - other.body.widthMm / 2 < column.alongMm + halfMm &&
      other.alongMm + other.body.widthMm / 2 > column.alongMm - halfMm,
  );
}

function columnSteps(result: Generated): readonly GenerationStep[] {
  return result.log.steps.filter(
    (step) => step.role === OVER_BODY_ROLE && step.id !== FRIDGE_STEP_ID,
  );
}

const lRoomArb = (heightMm: fc.Arbitrary<number>): fc.Arbitrary<DesignRoom> =>
  fc
    .record({
      widthMm: fc.integer({ min: 1800, max: 6000 }),
      depthMm: fc.integer({ min: 1600, max: 6000 }),
      heightMm,
      cornerDirection: fc.constantFrom("left" as const, "right" as const),
    })
    .map((fields) => ({ shape: "L" as const, ...fields }));
const uRoomArb = (heightMm: fc.Arbitrary<number>): fc.Arbitrary<DesignRoom> =>
  fc
    .record({
      widthMm: fc.integer({ min: 2700, max: 6000 }),
      depthMm: fc.integer({ min: 1600, max: 6000 }),
      wallCMm: fc.integer({ min: 1600, max: 6000 }),
      heightMm,
    })
    .map((fields) => ({ shape: "U" as const, ...fields }));
const linearRoomArb = (
  heightMm: fc.Arbitrary<number>,
): fc.Arbitrary<DesignRoom> =>
  fc
    .record({ widthMm: fc.integer({ min: 1200, max: 6000 }), heightMm })
    .map((fields) => ({ shape: "linear" as const, depthMm: 3400, ...fields }));
const anyRoomAt = (heightMm: fc.Arbitrary<number>): fc.Arbitrary<DesignRoom> =>
  fc.oneof(lRoomArb(heightMm), uRoomArb(heightMm), linearRoomArb(heightMm));

const CEILING_WITH_A_TOP_MM = fc.integer({ min: GRID_TOP_MM, max: 3900 });

describe("one 400 mm cabinet over every tall column, from a 2600 mm ceiling (ADR 0193 decisions 2 and 3)", () => {
  it("stands exactly one wall cabinet on each column's top, of its own span, as its over-body step", () => {
    const reach = { columns: 0 };
    fc.assert(
      fc.property(anyRoomAt(CEILING_WITH_A_TOP_MM), (room) => {
        const result = composedOrSkip(room);
        if (result === undefined) return;
        const { design } = result;

        for (const column of columnsOf(design, room)) {
          const over = standingOver(design, column);
          const label = `${JSON.stringify(room)} ${column.body.buildId} ${column.id}`;

          expect(over.length, label).toBe(1);
          const [cabinet] = over;
          expect(cabinet?.body.buildId, label).toBe("wall-cabinet");
          expect(cabinet?.wall, label).toBe(column.wall);
          expect(cabinet?.alongMm, label).toBe(column.alongMm);
          expect(cabinet?.body.widthMm, label).toBe(column.body.widthMm);
          expect(cabinet?.y0Mm, label).toBe(COLUMN_TOP_MM);
          expect(cabinet?.body.heightMm, label).toBe(COLUMN_CABINET_HEIGHT_MM);

          const columnStep = result.log.steps.find(
            (step) =>
              step.status === "placed" && step.placementId === column.id,
          );
          const overStep = result.log.steps.find(
            (step) =>
              step.status === "placed" && step.placementId === cabinet?.id,
          );
          expect(overStep?.role, label).toBe(OVER_BODY_ROLE);
          expect(columnStep, label).toBeDefined();
          expect(overStep?.id, label).toBe(
            `over-body:${columnStep?.id ?? "missing"}`,
          );
          reach.columns += 1;
        }
      }),
      { seed: SEED, numRuns: RUNS },
    );
    // Without this the property passes vacuously in a sweep that never places a column.
    expect(reach.columns).toBeGreaterThanOrEqual(50);
  });

  it("stands a cabinet over no corner piece, and none that is not over a body the catalogue owes one", () => {
    fc.assert(
      fc.property(anyRoomAt(CEILING_WITH_A_TOP_MM), (room) => {
        const result = composedOrSkip(room);
        if (result === undefined) return;
        const { design } = result;
        const owedBodies = design.placements.filter(
          (placement) =>
            COLUMN_BUILD_IDS.includes(placement.body.buildId) ||
            placement.body.buildId === "fridge-free",
        );

        for (const step of result.log.steps) {
          if (step.role !== OVER_BODY_ROLE || step.status !== "placed")
            continue;
          const cabinet = design.placements.find(
            (placement) => placement.id === step.placementId,
          );
          expect(
            owedBodies.some(
              (body) =>
                body.wall === cabinet?.wall && body.alongMm === cabinet.alongMm,
            ),
            `${JSON.stringify(room)} ${step.id}`,
          ).toBe(true);
        }
      }),
      { seed: SEED, numRuns: RUNS },
    );
  });
});

describe("the floor of the cabinet owed over a body is the body's declared top (ADR 0193 decision 2)", () => {
  const CATALOG = buildKitchenLBodyCatalog(600);

  it.each([
    ["tall-pantry", 2200],
    ["tall-oven-tower", 2200],
    ["tall-fridge-housing", 2200],
    ["fridge-free", 1850],
  ])("stands over a %s on %i mm", (buildId, topMm) => {
    expect(floorOfTheWallBodyOverBody({ y0Mm: 0, buildId }, CATALOG)).toBe(
      topMm,
    );
  });

  it("adds the body's own floor to its declared height", () => {
    expect(
      floorOfTheWallBodyOverBody(
        { y0Mm: 100, buildId: "tall-pantry" },
        CATALOG,
      ),
    ).toBe(2300);
  });

  it("refuses a row the catalogue does not hold, which has no top to stand on", () => {
    expect(() =>
      floorOfTheWallBodyOverBody({ y0Mm: 0, buildId: "no-such-row" }, CATALOG),
    ).toThrow(/no-such-row declares no height/);
  });
});

describe("the ceiling decides, at the millimetre the top row does (ADR 0193 decision 3)", () => {
  const L_WITH_A_TOWER: DesignRoom = {
    shape: "L",
    widthMm: 4100,
    depthMm: 3300,
    heightMm: 2600,
  };

  it("logs OPENING_TOO_SHORT and leaves the design as it was one millimetre under 2600", () => {
    const room = { ...L_WITH_A_TOWER, heightMm: 2599 };
    const result = composed(room);
    const steps = columnSteps(result);

    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) {
      expect(step.status, step.id).toBe("not_placed");
      if (step.status === "not_placed") {
        expect(step.reason.code, step.id).toBe("OPENING_TOO_SHORT");
      }
    }
    const baseline = generateBefore(room);
    expect(baseline.ok && baseline.design).toStrictEqual(result.design);
  });

  it("places the cabinet at 2600", () => {
    const steps = columnSteps(composed(L_WITH_A_TOWER));

    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) expect(step.status, step.id).toBe("placed");
  });

  it("attempts nothing at 2200, where no opening exists over the column", () => {
    const steps = columnSteps(composed({ ...L_WITH_A_TOWER, heightMm: 2200 }));

    expect(steps.length).toBeGreaterThan(0);
    for (const step of steps) {
      expect(step.status, step.id).toBe("not_placed");
      if (step.status === "not_placed") {
        expect(step.reason.code, step.id).toBe("NO_OPENING");
        expect(step.commands, step.id).toEqual([]);
      }
    }
  });

  it("switches on at the same ceiling as the top row, across 2590 to 2610", () => {
    for (let heightMm = 2590; heightMm <= 2610; heightMm += 1) {
      const room = { ...L_WITH_A_TOWER, heightMm };
      const result = composed(room);
      const isACabinetOverAColumn = columnSteps(result).some(
        (step) => step.status === "placed",
      );
      const isATopRow = result.log.steps.some(
        (step) => step.role === "top" && step.status === "placed",
      );

      expect(isACabinetOverAColumn, String(heightMm)).toBe(isATopRow);
      expect(isATopRow, String(heightMm)).toBe(hasRoomForATopRow(room));
    }
  });
});

describe("nothing stands above the 2600 line, at any ceiling (ADR 0193 decision 3)", () => {
  it("tops every generated body at 2600 mm or lower in rooms 2900, 3000 and 3900 high", () => {
    for (const heightMm of [2900, 3000, 3900]) {
      fc.assert(
        fc.property(anyRoomAt(fc.constant(heightMm)), (room) => {
          const result = composedOrSkip(room);
          if (result === undefined) return;
          const highest = Math.max(
            ...result.design.placements.map(
              (placement) => placement.y0Mm + placement.body.heightMm,
            ),
          );

          expect(highest, JSON.stringify(room)).toBeLessThanOrEqual(
            GRID_TOP_MM,
          );
        }),
        { seed: SEED, numRuns: 40 },
      );
    }
  });
});

describe("the cabinet over a column is built at the kitchen's cabinet depth, the fridge's at the deepest (ADR 0193 decision 4)", () => {
  const ROOM: DesignRoom = {
    shape: "L",
    widthMm: 5200,
    depthMm: 3000,
    heightMm: 2900,
  };

  function builtDepthMm(design: Design, placement: DesignPlacement): number {
    const record = derivePlacementRecords(
      design,
      buildKitchenLBodyCatalog(cabinetDepthMmOf(design)),
    ).find(({ id }) => id === placement.id);
    if (record === undefined) throw new Error(`no record for ${placement.id}`);
    return Math.round(record.frame.d * 1000);
  }

  function placedBy(result: Generated, stepId: string): DesignPlacement {
    const step = result.log.steps.find(({ id }) => id === stepId);
    const placement = result.design.placements.find(
      ({ id }) => step?.status === "placed" && id === step.placementId,
    );
    if (placement === undefined) throw new Error(`${stepId} placed nothing`);
    return placement;
  }

  it.each(SETTINGS_MM)(
    "builds it to the cabinet-depth line at a %i mm setting, and the fridge's to 700",
    (cabinetDepthMm) => {
      const result = composed(ROOM, cabinetDepthMm);
      const columnStepIds = columnSteps(result).map(({ id }) => id);

      expect(columnStepIds.length).toBeGreaterThan(0);
      for (const stepId of columnStepIds) {
        expect(
          builtDepthMm(result.design, placedBy(result, stepId)) +
            WALL_FRONT_ASSEMBLY_MM,
        ).toBe(
          columnBuildDepthMm({
            cabinetDepthMm,
            hasFullHeightUnder: true,
            hasDeepWallBodyUnder: false,
          }),
        );
      }
      expect(
        builtDepthMm(result.design, placedBy(result, FRIDGE_STEP_ID)) +
          WALL_FRONT_ASSEMBLY_MM,
      ).toBe(deepestDeclaredCabinetDepthMm());
    },
  );
});

describe("a large U's back wall keeps its exception (ADR 0193 decision 5; N3 revised 11, O4)", () => {
  const CATALOG = buildKitchenLBodyCatalog(600);
  const pantryOn = (wall: "A" | "B") =>
    plannedBaseAt({
      id: "column:test",
      role: "storage",
      buildId: "tall-pantry",
      widthMm: 600,
      wall,
      startMm: 0,
    });
  // The population is empty in the generated grid (no tall body stands on wall A of a large U), so this is a declared
  // witness: a body built by hand on the wall, at the boundary 9 999 / 10 000.
  const uRoomTotalling = (totalMm: number): DesignRoom => ({
    shape: "U",
    widthMm: totalMm - 6000,
    depthMm: 3000,
    wallCMm: 3000,
    heightMm: 2600,
  });

  it("owes nothing over a pantry on wall A of a U totalling 10 000 mm, and a cabinet at 9 999 mm", () => {
    const owed = (totalMm: number) =>
      isAWallBodyOwedOverBody(
        { wall: "A", buildId: "tall-pantry" },
        { room: uRoomTotalling(totalMm), catalog: CATALOG },
      );

    expect(owed(10_000)).toBe(false);
    expect(owed(9999)).toBe(true);
  });

  it("owes it on the side walls of a large U, and over no row that stops at the wall row's floor", () => {
    const context = { room: uRoomTotalling(11_000), catalog: CATALOG };

    expect(
      isAWallBodyOwedOverBody({ wall: "B", buildId: "tall-pantry" }, context),
    ).toBe(true);
    expect(
      isAWallBodyOwedOverBody({ wall: "C", buildId: "fridge-free" }, context),
    ).toBe(true);
    expect(
      isAWallBodyOwedOverBody({ wall: "B", buildId: "base-cabinet" }, context),
    ).toBe(false);
  });

  it("counts a wall cabinet among what a column on wall B carries, and none on wall A, for the absorb", () => {
    const large = { room: uRoomTotalling(11_000), catalog: CATALOG };

    expect(buildIdsOverAPlannedBase(pantryOn("B"), large)).toEqual([
      "wall-cabinet",
    ]);
    expect(buildIdsOverAPlannedBase(pantryOn("A"), large)).toEqual([]);
  });

  it("puts nothing above a large U's wall A base but a hood and its top cabinet over each hob, as the earlier generator did", () => {
    let largeRooms = 0;
    fc.assert(
      fc.property(uRoomArb(CEILING_WITH_A_TOP_MM), (room) => {
        if (!isLargeUWrittenOut(room)) return;
        const now = composedOrSkip(room);
        const before = generateBefore(room);
        if (now === undefined || !before.ok) return;
        largeRooms += 1;
        const label = JSON.stringify(room);

        expect(aboveTheBaseOnWallA(now.design), label).toEqual(
          hoodsAndTheirTopsOverTheHobsOnWallA(now.design),
        );
        expect(aboveTheBaseOnWallA(now.design), label).toEqual(
          aboveTheBaseOnWallA(before.design),
        );
      }),
      { seed: SEED, numRuns: RUNS },
    );
    expect(largeRooms).toBeGreaterThanOrEqual(30);
  });

  // No generated U puts a column on wall A, so the owing rule's back-wall exception has no generated column to act
  // on. It is exercised on a column built by hand, in every large U the generator is sampled over.
  it("owes nothing over a pantry built by hand on wall A of every large U sampled, and a cabinet over one on wall B", () => {
    let largeRooms = 0;
    fc.assert(
      fc.property(uRoomArb(CEILING_WITH_A_TOP_MM), (room) => {
        const label = JSON.stringify(room);
        const context = { room, catalog: buildKitchenLBodyCatalog(600) };
        const isOwedOverAPantryOn = (wall: "A" | "B") =>
          isAWallBodyOwedOverBody({ wall, buildId: "tall-pantry" }, context);

        expect(isOwedOverAPantryOn("B"), label).toBe(true);
        expect(isOwedOverAPantryOn("A"), label).toBe(!isLargeUWrittenOut(room));
        if (isLargeUWrittenOut(room)) largeRooms += 1;
      }),
      { seed: SEED, numRuns: RUNS },
    );
    expect(largeRooms).toBeGreaterThanOrEqual(30);
  });
});

describe("nothing else changes (ADR 0193 decision 2)", () => {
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

  it("keeps every other placement by geometry and refuses the same rooms", () => {
    let compared = 0;
    fc.assert(
      fc.property(anyRoomAt(CEILING_WITH_A_TOP_MM), (room) => {
        const now = generate(room);
        const before = generateBefore(room);
        const label = JSON.stringify(room);

        expect(now.ok, label).toBe(before.ok);
        if (!now.ok || !before.ok) return;
        const added = new Set(
          columnSteps(now).flatMap((step) =>
            step.status === "placed" ? [step.placementId] : [],
          ),
        );

        expect(geometryOf(now.design, added), label).toEqual(
          geometryOf(before.design, new Set()),
        );
        compared += 1;
      }),
      { seed: SEED, numRuns: RUNS },
    );
    expect(compared).toBeGreaterThanOrEqual(80);
  });

  it("replays the log of a kitchen with the cabinets over its columns to the same design", () => {
    const result = composed({
      shape: "L",
      widthMm: 5200,
      depthMm: 3000,
      heightMm: 2900,
    });

    expect(columnSteps(result).length).toBeGreaterThan(0);
    expect(
      replayGenerationLog({
        log: result.log,
        probeAt: createFakeProbeFactory(),
      }),
    ).toStrictEqual(result.design);
  });
});

describe("the placement cap (ADR 0193 consequences)", () => {
  it("holds the largest generated room under the design cap, the new cabinets included", () => {
    const largest = composed({
      shape: "U",
      widthMm: 5900,
      depthMm: 6000,
      wallCMm: 6000,
      heightMm: 2600,
    });

    expect(largest.design.placements.length).toBeGreaterThan(40);
    expect(largest.design.placements.length).toBeLessThan(MAX_PLACEMENTS);
  });

  it("holds every sampled room under the cap at the highest ceiling", () => {
    fc.assert(
      fc.property(anyRoomAt(fc.constant(3900)), (room) => {
        const result = composedOrSkip(room);
        if (result === undefined) return;

        expect(
          result.design.placements.length,
          JSON.stringify(room),
        ).toBeLessThan(MAX_PLACEMENTS);
      }),
      { seed: SEED, numRuns: 60 },
    );
  });
});
