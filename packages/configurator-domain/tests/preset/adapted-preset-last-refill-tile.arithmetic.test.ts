// What the refill plans past the owner's last column, stated as arithmetic and checked against every room the preset's
// window offers (3600 to 4800 mm on a straight wall): whole 600 mm tiles, a remainder of the fill floor or more as a
// tile of its own, and a remainder under it (kept to an even width, the shell's trim) taken by the LAST tile and never
// by a column the owner saved. Rooms both shorter and longer than the preset's, a free end of one tile and of several,
// an odd and an even remainder, and the rows above the tiles all come out of the one sweep.
import { describe, expect, it, vi } from "vitest";

import {
  buildKitchenLBodyCatalog,
  type Design,
  type DesignRoom,
} from "../../src/index.js";
import { floorRunsOf } from "../../src/preset/target-shell.js";
import { tilesOfFreeEnd } from "../../src/preset/free-end-refill.js";
import {
  adaptedOrThrow,
  designWithout,
  designWithoutBodies,
  endMmOf,
  FILL_FLOOR_MM,
  floorRunsAtDepth,
  generatedKitchen,
  STORAGE_WIDTH_MM,
} from "../support/adapted-preset-kitchens.js";

vi.mock("../../src/preset/refill-tile-absorb.js", async (importOriginal) => {
  const { withTheRefillTileAbsorbSwitchable } = await import(
    "../support/preset-refill-absorb-switch.js"
  );
  return withTheRefillTileAbsorbSwitchable(await importOriginal());
});

const PRESET_ROOM: DesignRoom = {
  shape: "linear",
  widthMm: 4200,
  depthMm: 3400,
  heightMm: 2600,
};
const WALL_ROW_Y0_MM = 1500;
const TOP_ROW_Y0_MM = 2200;
/** The customer cleared the pantry and the oven tower: the bottle column ends the owner's run at 2800 mm. */
const OWNER_RUN_ENDS_MM = 2800;
const preset = designWithoutBodies(generatedKitchen(PRESET_ROOM), [
  "tall-pantry",
  "tall-oven-tower",
]);

/** The widths the refill must plan for a free end of `spanMm`, by the leftover rule and the fill floor alone. */
function expectedTileWidthsMm(spanMm: number): readonly number[] {
  const storageCount = Math.floor(spanMm / STORAGE_WIDTH_MM);
  const remainderMm = spanMm - storageCount * STORAGE_WIDTH_MM;
  const evenRemainderMm = remainderMm - (remainderMm % 2);
  const whole = Array.from({ length: storageCount }, () => STORAGE_WIDTH_MM);
  if (evenRemainderMm === 0) return whole;
  if (evenRemainderMm >= FILL_FLOOR_MM) return [...whole, evenRemainderMm];
  return storageCount === 0
    ? []
    : [...whole.slice(0, -1), STORAGE_WIDTH_MM + evenRemainderMm];
}

function tilesAt(design: Design, y0Mm: number) {
  return design.placements
    .filter(
      (member) =>
        member.y0Mm === y0Mm &&
        member.alongMm - member.body.widthMm / 2 >= OWNER_RUN_ENDS_MM,
    )
    .sort((first, second) => first.alongMm - second.alongMm);
}

const ROOM_WIDTHS_MM = Array.from(
  { length: 1201 },
  (_, step) => PRESET_ROOM.widthMm - 600 + step,
);

describe("a straight wall's free end, in every room the preset's window offers", () => {
  it("plans whole tiles and gives a remainder under the floor to the last of them, and to nothing the preset held", () => {
    let absorbed = 0;

    for (const widthMm of ROOM_WIDTHS_MM) {
      const room = { ...PRESET_ROOM, widthMm };
      const { design } = adaptedOrThrow(preset, room);
      const runEndMm = floorRunsAtDepth(room, 600).A?.endMm ?? 0;
      const expectedMm = expectedTileWidthsMm(runEndMm - OWNER_RUN_ENDS_MM);

      const base = tilesAt(design, 0);
      expect(
        base.map(({ body }) => body.widthMm),
        `room ${String(widthMm)}`,
      ).toStrictEqual(expectedMm);
      let edgeMm = OWNER_RUN_ENDS_MM;
      for (const tile of base) {
        expect(
          tile.alongMm - tile.body.widthMm / 2,
          `room ${String(widthMm)}`,
        ).toBe(edgeMm);
        edgeMm = endMmOf({ alongMm: tile.alongMm, widthMm: tile.body.widthMm });
      }
      for (const rowMm of [WALL_ROW_Y0_MM, TOP_ROW_Y0_MM]) {
        expect(
          tilesAt(design, rowMm).map(({ body }) => body.widthMm),
          `room ${String(widthMm)} row ${String(rowMm)}`,
        ).toStrictEqual(expectedMm);
      }
      expect(
        design.placements.find(({ id }) => id === "n4")?.body.widthMm,
      ).toBe(300);
      if (expectedMm.some((width) => width > STORAGE_WIDTH_MM)) {
        absorbed += 1;
      }
    }

    expect(absorbed).toBeGreaterThan(300);
  });

  it("only the last of several tiles is wider than 600 mm", () => {
    const room = { ...PRESET_ROOM, widthMm: 4620 };
    const { design } = adaptedOrThrow(preset, room);

    expect(tilesAt(design, 0).map(({ body }) => body.widthMm)).toStrictEqual([
      600, 600, 620,
    ]);
  });
});

describe("the tiling of a free end of any whole-millimetre span, odd spans included", () => {
  const catalog = buildKitchenLBodyCatalog(600);
  const tiling = { room: PRESET_ROOM, catalog, topRowWalls: new Set<"A">() };
  const SPANS_MM = Array.from({ length: 3001 }, (_, span) => span);

  it("is the leftover rule with the remainder under the floor given to the last tile, for every span from 0 to 3000 mm", () => {
    for (const spanMm of SPANS_MM) {
      const tiles = tilesOfFreeEnd(
        { wall: "A", runStartMm: 0, startMm: 1000, endMm: 1000 + spanMm },
        tiling,
      );

      const expectedMm = expectedTileWidthsMm(spanMm);
      const bareMm =
        spanMm -
        (spanMm % 2) -
        expectedMm.reduce((sum, width) => sum + width, 0);
      expect(
        tiles.filter(({ isFilled }) => isFilled).map(({ widthMm }) => widthMm),
        `span ${String(spanMm)}`,
      ).toStrictEqual(expectedMm);
      expect(
        tiles.filter(({ isFilled }) => !isFilled).map(({ widthMm }) => widthMm),
        `span ${String(spanMm)}`,
      ).toStrictEqual(bareMm > 0 ? [bareMm] : []);
      expect(tiles.at(0)?.startMm ?? 1000, `span ${String(spanMm)}`).toBe(1000);
    }
  });
});

describe("an L's wall A, with the pantry and the oven tower cleared and the corner turned either way", () => {
  const L_ROOM: DesignRoom = {
    shape: "L",
    widthMm: 4400,
    depthMm: 3200,
    heightMm: 2600,
  };
  const OWNER_END_MM = 3000;
  const lPreset = designWithoutBodies(generatedKitchen(L_ROOM), [
    "tall-pantry",
    "tall-oven-tower",
  ]);

  it.each(["left", "right"] as const)(
    "%s: every room 600 mm shorter to 600 mm longer plans the leftover rule's tiles, the last taking what is under the floor",
    (cornerDirection) => {
      let absorbed = 0;

      for (
        let widthMm = L_ROOM.widthMm - 600;
        widthMm <= L_ROOM.widthMm + 600;
        widthMm += 1
      ) {
        const room = { ...L_ROOM, widthMm, cornerDirection };
        const { design } = adaptedOrThrow(lPreset, room);
        const runEndMm = floorRunsAtDepth(room, 600).A?.endMm ?? 0;
        const expectedMm = expectedTileWidthsMm(runEndMm - OWNER_END_MM);

        for (const rowMm of [0, WALL_ROW_Y0_MM, TOP_ROW_Y0_MM]) {
          const widthsMm = design.placements
            .filter(
              (member) =>
                member.wall === "A" &&
                member.y0Mm === rowMm &&
                member.alongMm - member.body.widthMm / 2 >= OWNER_END_MM,
            )
            .sort((first, second) => first.alongMm - second.alongMm)
            .map(({ body }) => body.widthMm);
          expect(
            widthsMm,
            `room ${String(widthMm)} row ${String(rowMm)}`,
          ).toStrictEqual(expectedMm);
        }
        if (expectedMm.some((width) => width > STORAGE_WIDTH_MM)) absorbed += 1;
      }

      expect(absorbed).toBeGreaterThan(300);
    },
  );
});

describe("an L's wall B with nothing the customer placed left on it, so the whole run is free end", () => {
  const L_ROOM: DesignRoom = {
    shape: "L",
    widthMm: 4400,
    depthMm: 3200,
    heightMm: 2600,
  };
  const isTheCustomers = (buildId: string) => !buildId.includes("corner");

  it.each([600, 700])(
    "at %i mm depth: every room 600 mm shallower to 600 mm deeper is tiled from the corner by the leftover rule, the last tile taking what is under the floor",
    (cabinetDepthMm) => {
      const bare = designWithout(
        generatedKitchen(L_ROOM, cabinetDepthMm),
        ({ wall, body }) => wall === "B" && isTheCustomers(body.buildId),
      );
      let absorbed = 0;

      for (
        let depthMm = L_ROOM.depthMm - 600;
        depthMm <= L_ROOM.depthMm + 600;
        depthMm += 1
      ) {
        const room = { ...L_ROOM, depthMm };
        const { design } = adaptedOrThrow(bare, room);
        const run = floorRunsOf(room).B;
        const expectedMm = expectedTileWidthsMm(
          (run?.endMm ?? 0) - (run?.startMm ?? 0),
        );

        // A fill continues a wall's top row and never starts one: wall B holds none of the customer's, so none is added.
        const topRowMm = TOP_ROW_Y0_MM;
        for (const rowMm of [0, WALL_ROW_Y0_MM, topRowMm]) {
          const widthsMm = design.placements
            .filter(
              (member) =>
                member.wall === "B" &&
                member.y0Mm === rowMm &&
                isTheCustomers(member.body.buildId),
            )
            .sort((first, second) => first.alongMm - second.alongMm)
            .map(({ body }) => body.widthMm);
          expect(
            widthsMm,
            `depth ${String(depthMm)} row ${String(rowMm)}`,
          ).toStrictEqual(rowMm === topRowMm ? [] : expectedMm);
        }
        if (expectedMm.some((width) => width > STORAGE_WIDTH_MM)) absorbed += 1;
      }

      expect(absorbed).toBeGreaterThan(200);
    },
  );
});
