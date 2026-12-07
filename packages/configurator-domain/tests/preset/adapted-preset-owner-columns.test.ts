// The owner's saved column is never the one that takes a remainder (ADR 0167 Amendment B item 2, the 2026-12-05 note;
// ADR 0110 alternative D): not widened, not moved, on any wall, whichever way the room changed. Only a refill tile the
// adaptation plans itself is asked, and only the last one on its wall. The sweep states it for every column a preset
// holds; the witnesses state it where the owner's column is the run's end body (a tall pantry, a hob under its hood, a
// column an earlier adaptation made), on the walls an L and a U have.
import { fc } from "@fast-check/vitest";
import { isDeepStrictEqual } from "node:util";
import { describe, expect, it, vi } from "vitest";

import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  type Design,
  type DesignPlacement,
  type DesignRoom,
  type DesignWall,
} from "../../src/index.js";
import { derivePlacementRecords } from "../../src/void-engine.js";
import {
  ADAPTATIONS_BY_SHAPE,
  WALLS_OF,
} from "../support/adapted-preset-rooms.js";
import {
  adaptedBothWays,
  adaptedOrThrow,
  designWithout,
  endMmOf,
  floorRunsAtDepth,
  generatedKitchen,
  generatedKitchenOrUndefined,
  startMmOf,
} from "../support/adapted-preset-kitchens.js";
import { overlappingFramePairs } from "../support/frame-overlap-pairs.js";

vi.mock("../../src/preset/refill-tile-absorb.js", async (importOriginal) => {
  const { withTheRefillTileAbsorbSwitchable } = await import(
    "../support/preset-refill-absorb-switch.js"
  );
  return withTheRefillTileAbsorbSwitchable(await importOriginal());
});

const SEED = 20_261_207;
const RUNS = 250;

function bareFloorColumnsOn(design: Design, wall: DesignWall) {
  return (design.emptyColumns ?? [])
    .filter((entry) => entry.wall === wall && entry.y0Mm === 0)
    .map(({ alongMm, widthMm }) => [alongMm - widthMm / 2, widthMm]);
}

function floorBodiesOn(
  design: Design,
  wall: DesignWall,
): readonly (readonly [string, number, number])[] {
  return design.placements
    .filter((member) => member.wall === wall && member.y0Mm === 0)
    .map((member) => [
      member.body.buildId,
      member.alongMm,
      member.body.widthMm,
    ]);
}

function placementWithId(design: Design, id: string): DesignPlacement {
  const found = design.placements.find((member) => member.id === id);
  if (found === undefined) throw new Error(`no placement ${id}`);
  return found;
}

type WhatBecame =
  | "AS_SAVED"
  | "REMOVED_AND_DECLARED"
  | "CORNER_PIECE_DROPPED_AND_DECLARED"
  | "MOVED_AS_WITHOUT_THE_ABSORB"
  | "GONE_OR_CHANGED";

/** What the adapted design holds of a body the preset held. The body's id is no witness: the refill reuses the ids of
 *  bodies it removed, so a body is judged by its whole placement. */
function whatBecameOf(
  held: DesignPlacement,
  adapted: {
    live: Design;
    off: Design;
    declaredGone: string[];
    isACornerPieceDropped: boolean;
  },
): WhatBecame {
  if (
    adapted.live.placements.some((member) => isDeepStrictEqual(member, held))
  ) {
    return "AS_SAVED";
  }
  const key = `${held.wall}|${held.body.buildId}|${String(held.body.widthMm)}`;
  const declared = adapted.declaredGone.indexOf(key);
  if (declared >= 0) {
    adapted.declaredGone.splice(declared, 1);
    return "REMOVED_AND_DECLARED";
  }
  const isACornerPiece =
    buildKitchenLBodyCatalog(600).get(held.body.buildId)?.structuralReason !==
    undefined;
  const isStillThere = adapted.live.placements.some(({ id }) => id === held.id);
  if (isACornerPiece && adapted.isACornerPieceDropped && !isStillThere) {
    return "CORNER_PIECE_DROPPED_AND_DECLARED";
  }
  const moved = adapted.live.placements.find(
    (member) =>
      member.id === held.id &&
      member.wall === held.wall &&
      member.y0Mm === held.y0Mm &&
      member.body.buildId === held.body.buildId &&
      member.body.widthMm === held.body.widthMm,
  );
  const isMovedAsWithoutTheAbsorb =
    moved !== undefined &&
    adapted.off.placements.some((member) => isDeepStrictEqual(member, moved));
  return isMovedAsWithoutTheAbsorb
    ? "MOVED_AS_WITHOUT_THE_ABSORB"
    : "GONE_OR_CHANGED";
}

describe("a column the preset holds is never widened or moved by the absorb", () => {
  it.each(ADAPTATIONS_BY_SHAPE)(
    "%s: every preset body is in the adapted design as saved, removed and declared, or where the absorb-off adaptation has it",
    (shape, adaptations) => {
      let bareAfterTheOwnersColumn = 0;

      fc.assert(
        fc.property(adaptations, ({ presetAt, room }) => {
          const preset = generatedKitchenOrUndefined(
            presetAt.room,
            presetAt.cabinetDepthMm,
          );
          fc.pre(preset !== undefined);
          const { live, off } = adaptedBothWays(preset, room);
          if (!live.ok || !off.ok) return;

          const declaredGone = live.changes.removed.map(
            ({ wall, buildId, widthMm }) =>
              `${wall}|${buildId}|${String(widthMm)}`,
          );
          for (const held of preset.placements) {
            expect(
              whatBecameOf(held, {
                live: live.design,
                off: off.design,
                declaredGone,
                isACornerPieceDropped: live.changes.droppedCornerPieceCount > 0,
              }),
              `${held.id} ${held.body.buildId} ${String(held.body.widthMm)} on ${held.wall}`,
            ).not.toBe("GONE_OR_CHANGED");
          }
          for (const wall of WALLS_OF[shape]) {
            const runEndMm =
              floorRunsAtDepth(room, cabinetDepthMmOf(live.design))[wall]
                ?.endMm ?? 0;
            const trailing = bareFloorColumnsOn(live.design, wall).find(
              ([startMm, widthMm]) =>
                (startMm ?? 0) + (widthMm ?? 0) >= runEndMm - 1,
            );
            const beside = live.design.placements.find(
              (member) =>
                member.wall === wall &&
                member.y0Mm === 0 &&
                endMmOf({
                  alongMm: member.alongMm,
                  widthMm: member.body.widthMm,
                }) === trailing?.[0],
            );
            if (
              beside !== undefined &&
              preset.placements.some((held) => isDeepStrictEqual(held, beside))
            ) {
              bareAfterTheOwnersColumn += 1;
            }
          }
        }),
        { seed: SEED, numRuns: RUNS },
      );

      expect(bareAfterTheOwnersColumn).toBeGreaterThan(0);
    },
  );
});

describe("an L whose walls A and B both lose space", () => {
  const PRESET_ROOM: DesignRoom = {
    shape: "L",
    widthMm: 4400,
    depthMm: 3200,
    heightMm: 2600,
  };
  const preset = generatedKitchen(PRESET_ROOM);
  const room: DesignRoom = { ...PRESET_ROOM, widthMm: 4300, depthMm: 2650 };

  it("wall A's refill tile takes its 100 mm and wall B's owner column stays 300 mm with its remainder bare", () => {
    const { design } = adaptedOrThrow(preset, room);
    const runEndB = floorRunsAtDepth(room, 600).B?.endMm ?? 0;

    expect(floorBodiesOn(design, "A").at(-1)).toStrictEqual([
      "base-cabinet",
      3950,
      700,
    ]);
    expect(endMmOf({ alongMm: 3950, widthMm: 700 })).toBe(
      floorRunsAtDepth(room, 600).A?.endMm,
    );
    expect(placementWithId(design, "n9").body.widthMm).toBe(300);
    expect(floorBodiesOn(design, "B").at(-1)).toStrictEqual([
      "base-cabinet",
      2250,
      300,
    ]);
    const [bare] = bareFloorColumnsOn(design, "B");
    expect(bare?.[0]).toBe(2400);
    expect((bare?.[0] ?? 0) + (bare?.[1] ?? 0)).toBeGreaterThanOrEqual(
      runEndB - 1,
    );
    expect(bare?.[1]).toBeLessThan(200);
  });
});

describe("the corner pieces that stand at the end of a short wall B", () => {
  const PRESET_ROOM: DesignRoom = {
    shape: "L",
    widthMm: 4400,
    depthMm: 1100,
    heightMm: 2600,
  };
  const preset = generatedKitchen(PRESET_ROOM);
  const cornerPieces = preset.placements.filter(
    ({ wall, body }) => wall === "B" && body.buildId.includes("corner"),
  );

  it.each([1, 2, 60, 150])(
    "a wall B %i mm deeper keeps every corner piece as saved, with the absorb and without it, and the same design in both",
    (growthMm) => {
      const room = { ...PRESET_ROOM, depthMm: PRESET_ROOM.depthMm + growthMm };
      const { live, off } = adaptedBothWays(preset, room);

      if (!live.ok || !off.ok) throw new Error("not offered");
      expect(cornerPieces.length).toBeGreaterThan(1);
      for (const piece of cornerPieces) {
        expect(live.design.placements).toContainEqual(piece);
        expect(off.design.placements).toContainEqual(piece);
      }
      expect(live.design.placements).toStrictEqual(off.design.placements);
      expect(live.design.emptyColumns).toStrictEqual(off.design.emptyColumns);
      if (growthMm === 60) {
        expect(bareFloorColumnsOn(live.design, "B")).toHaveLength(1);
      }
    },
  );
});

describe("a tall pantry that ends the run is the owner's column and is never taken", () => {
  const PRESET_ROOM: DesignRoom = {
    shape: "L",
    widthMm: 4400,
    depthMm: 3200,
    heightMm: 2600,
  };
  const preset = generatedKitchen(PRESET_ROOM);

  it.each([1, 50, 100, 198])(
    "a room %i mm longer keeps the 800 mm pantry as saved and the extra space bare, as without the absorb",
    (growthMm) => {
      const room = { ...PRESET_ROOM, widthMm: PRESET_ROOM.widthMm + growthMm };
      const { live, off } = adaptedBothWays(preset, room);

      if (!live.ok || !off.ok) throw new Error("not offered");
      expect(live.design).toStrictEqual(off.design);
      const pantry = placementWithId(live.design, "n6");
      expect(pantry).toStrictEqual(placementWithId(preset, "n6"));
      expect(pantry.body.widthMm).toBe(800);
      expect(
        live.design.placements.filter(
          (member) =>
            member.wall === "A" &&
            member.y0Mm === 0 &&
            startMmOf({
              alongMm: member.alongMm,
              widthMm: member.body.widthMm,
            }) >= endMmOf({ alongMm: pantry.alongMm, widthMm: 800 }),
        ),
      ).toStrictEqual([]);
    },
  );
});

describe("a hob and its hood that end the run are the owner's column and are never taken", () => {
  const PRESET_ROOM: DesignRoom = {
    shape: "linear",
    widthMm: 1200,
    depthMm: 3400,
    heightMm: 2600,
  };
  const preset = generatedKitchen(PRESET_ROOM);
  const hobColumn = preset.placements.filter(({ alongMm }) => alongMm === 900);

  // The same hob column, with a 300 mm bottle column and 300 mm of bare end beyond it taken out of a 1500 mm kitchen
  // by the customer: the hob is the last column the preset holds, and 300 mm of bare floor stand beyond it.
  const longer = designWithout(
    generatedKitchen({ ...PRESET_ROOM, widthMm: 1500 }),
    ({ alongMm }) => alongMm === 1350,
  );

  it("is the run's end: a sink, a hob and the wall row over them", () => {
    expect(hobColumn.map(({ body }) => body.buildId)).toStrictEqual([
      "base-hob-oven",
      "hood",
      "wall-cabinet",
    ]);
  });

  it.each([1, 60, 150, 198])(
    "a room %i mm longer leaves the hob column and the hood as saved, and the extra space bare",
    (growthMm) => {
      const room = { ...PRESET_ROOM, widthMm: PRESET_ROOM.widthMm + growthMm };
      const { live, off } = adaptedBothWays(preset, room);

      if (!live.ok || !off.ok) throw new Error("not offered");
      expect(live.design).toStrictEqual(off.design);
      expect(live.design.placements).toStrictEqual(preset.placements);
      expect(floorBodiesOn(live.design, "A")).toHaveLength(2);
    },
  );

  it.each([
    [1950, 750],
    [1998, 798],
  ])(
    "a 1500 mm kitchen cleared past its hob, in a room %i mm long, plans a %i mm tile beside the hob column and leaves it as saved",
    (roomMm, tileMm) => {
      const room = { ...PRESET_ROOM, widthMm: roomMm };
      const { design } = adaptedOrThrow(longer, room);

      for (const held of longer.placements.filter(
        ({ alongMm }) => alongMm === 900,
      )) {
        expect(placementWithId(design, held.id)).toStrictEqual(held);
      }
      expect(floorBodiesOn(design, "A").at(-1)?.[2]).toBe(tileMm);
    },
  );
});

describe("a U's back wall, up to its high end beside the right corner", () => {
  const SMALL_U: DesignRoom = {
    shape: "U",
    widthMm: 5200,
    depthMm: 2200,
    wallCMm: 2200,
    heightMm: 2600,
  };
  const LARGE_U: DesignRoom = {
    shape: "U",
    widthMm: 4900,
    depthMm: 3200,
    wallCMm: 3200,
    heightMm: 2600,
  };
  const GROWTHS_MM = Array.from({ length: 1201 }, (_, step) => step - 600);

  it.each([
    ["a small U", SMALL_U],
    ["a large U", LARGE_U],
  ])(
    "%s: across every wall A from 600 mm shorter to 600 mm longer, the tile ends flush at the corner zone, owner bodies stay as the absorb-off adaptation has them, and no frame meets another",
    (_name, presetRoom) => {
      const preset = generatedKitchen(presetRoom);
      let takenRooms = 0;

      for (const growthMm of GROWTHS_MM) {
        const room = { ...presetRoom, widthMm: presetRoom.widthMm + growthMm };
        const { live, off } = adaptedBothWays(preset, room);
        expect(live.ok, `A ${String(growthMm)}`).toBe(off.ok);
        if (!live.ok || !off.ok) continue;

        const widened = live.design.placements.filter(
          (member, index) =>
            member.body.widthMm !== off.design.placements[index]?.body.widthMm,
        );
        const others = live.design.placements.filter(
          (member) => !widened.includes(member),
        );
        expect(others, `A ${String(growthMm)}`).toStrictEqual(
          off.design.placements.filter(
            (member) =>
              !widened.some(
                ({ id, y0Mm }) => member.id === id && member.y0Mm === y0Mm,
              ),
          ),
        );
        const offPairs = overlappingFramePairs(
          derivePlacementRecords(off.design, buildKitchenLBodyCatalog(600)),
        );
        const livePairs = overlappingFramePairs(
          derivePlacementRecords(live.design, buildKitchenLBodyCatalog(600)),
        );
        expect(
          [...livePairs].filter((pair) => !offPairs.has(pair)),
          `A ${String(growthMm)}`,
        ).toStrictEqual([]);
        if (widened.length === 0) continue;
        takenRooms += 1;
        const floor = widened.find(({ y0Mm }) => y0Mm === 0);
        const runEndMm = floorRunsAtDepth(room, 600).A?.endMm ?? 0;
        expect(
          endMmOf({
            alongMm: floor?.alongMm ?? 0,
            widthMm: floor?.body.widthMm ?? 0,
          }),
          `A ${String(growthMm)}`,
        ).toBeGreaterThanOrEqual(runEndMm - 1);
        expect(
          endMmOf({
            alongMm: floor?.alongMm ?? 0,
            widthMm: floor?.body.widthMm ?? 0,
          }),
          `A ${String(growthMm)} beyond the run end`,
        ).toBeLessThanOrEqual(runEndMm);
        expect(widened.every(({ wall }) => wall === "A")).toBe(true);
      }

      expect(takenRooms).toBeGreaterThan(50);
    },
  );
});

describe("adapting a design the adaptation has already adapted", () => {
  const PRESET_ROOM: DesignRoom = {
    shape: "linear",
    widthMm: 4200,
    depthMm: 3400,
    heightMm: 2600,
  };
  const preset = generatedKitchen(PRESET_ROOM);
  const SHORTER: DesignRoom = { ...PRESET_ROOM, widthMm: 4100 };

  it("to the room it was adapted to is no change at all", () => {
    const first = adaptedOrThrow(preset, SHORTER);

    const again = adaptedOrThrow(first.design, SHORTER);

    expect(again.changes.isUnchanged).toBe(true);
    expect(again.design).toStrictEqual(first.design);
  });

  it("back to the room it was shortened from keeps the tile the absorb widened as the owner's column, with its 100 mm bare", () => {
    const first = adaptedOrThrow(preset, SHORTER);
    const absorbing = first.design.placements.find(
      ({ body }) => body.widthMm === 700 && body.buildId === "base-cabinet",
    );
    expect(absorbing).toBeDefined();

    const back = adaptedOrThrow(first.design, PRESET_ROOM);

    expect(placementWithId(back.design, absorbing?.id ?? "")).toStrictEqual(
      absorbing,
    );
    expect(floorBodiesOn(back.design, "A").at(-1)).toStrictEqual([
      "base-cabinet",
      3750,
      700,
    ]);
    expect(bareFloorColumnsOn(back.design, "A")).toStrictEqual([[4100, 100]]);
    expect(back.changes.isUnchanged).toBe(true);
  });

  it.each([-50, -150, 150])(
    "to a room %i mm off the adapted one re-plans the end instead of widening the 700 mm column it holds",
    (shiftMm) => {
      const first = adaptedOrThrow(preset, SHORTER);
      const room = { ...SHORTER, widthMm: SHORTER.widthMm + shiftMm };

      const { design } = adaptedOrThrow(first.design, room);

      const widths = floorBodiesOn(design, "A").map(([, , widthMm]) => widthMm);
      expect(Math.max(...widths)).toBeLessThanOrEqual(700);
      const runEndMm = floorRunsAtDepth(room, 600).A?.endMm ?? 0;
      const last = design.placements.filter(({ y0Mm }) => y0Mm === 0).at(-1);
      expect(
        endMmOf({
          alongMm: last?.alongMm ?? 0,
          widthMm: last?.body.widthMm ?? 0,
        }),
      ).toBeLessThanOrEqual(runEndMm);
    },
  );
});
