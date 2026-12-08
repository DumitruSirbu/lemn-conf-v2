// ADR 0167 Amendment C for a preset (Amendment B item 2, G-Q4: "yes, where simple"). A free end whose remainder is
// under the fill floor is taken by the refill tile that stands at the run's end, planned at `tile + r` in exact even
// millimetres, flush with the wall. It is never taken by a column the owner saved: those are not widened and not
// moved, no end group moves, and nothing reaches `setWidth`, which refuses an off-grid width.
import { describe, expect, it, vi } from "vitest";

import {
  adaptPresetToRoom,
  buildKitchenLBodyCatalog,
  generateKitchen,
  presetRoomOf,
  type Design,
  type DesignPlacement,
  type DesignRoom,
  type PresetAdaptation,
} from "../../src/index.js";
import { setWidth } from "../../src/commands/set-width.js";
import {
  CURRENT_SCHEMA_VERSION,
  migrateDesign,
} from "../../src/migrate-design.js";
import { WALL_ROW_Y0_MM } from "../../src/generation/upper-policy.js";
import { TOP_ROW_Y0_MM } from "../../src/push-to-open.js";
import { floorRunsOf } from "../../src/preset/target-shell.js";
import { createFakeProbeFactory } from "../support/fake-probe.js";
import { withoutThePresetRefillAbsorb } from "../support/preset-refill-absorb-switch.js";

vi.mock("../../src/preset/refill-tile-absorb.js", async (importOriginal) => {
  const { withTheRefillTileAbsorbSwitchable } = await import(
    "../support/preset-refill-absorb-switch.js"
  );
  return withTheRefillTileAbsorbSwitchable(await importOriginal());
});
vi.mock("../../src/commands/set-width.js", async (importOriginal) => {
  const real =
    await importOriginal<typeof import("../../src/commands/set-width.js")>();
  return { ...real, setWidth: vi.fn(real.setWidth) };
});

const OCCURRED_AT = "2026-12-05T10:00:00.000Z";
const CABINET_DEPTH_MM = 600;
const STORAGE_WIDTH_MM = 600;
/** The narrowest cabinet of a filled column: a remainder from here up is filled, not absorbed. */
const FILL_FLOOR_MM = 200;
/** Where the 100 mm bare end of the 4100 mm room stands: past the 600 mm tile that starts at 3400 mm. */
const BARE_END_PAST_MM = 4000;

function kitchenOf(room: DesignRoom): Design {
  const generated = generateKitchen({
    room,
    occurredAt: OCCURRED_AT,
    probeAt: createFakeProbeFactory(),
    newKitchenSettings: { cabinetDepthMm: CABINET_DEPTH_MM },
  });
  if (!generated.ok) throw new Error(`${JSON.stringify(room)} did not compose`);
  return generated.design;
}

function adapt(preset: Design, room: DesignRoom): PresetAdaptation {
  return adaptPresetToRoom({
    preset: { id: "preset", ...presetRoomOf(preset), design: preset },
    room,
    occurredAt: OCCURRED_AT,
    probeAt: createFakeProbeFactory(),
  });
}

function adaptedDesign(preset: Design, room: DesignRoom): Design {
  const adapted = adapt(preset, room);
  if (!adapted.ok) throw new Error(`not offered: ${JSON.stringify(adapted)}`);
  return adapted.design;
}

const PRESET_ROOM: DesignRoom = {
  shape: "linear",
  widthMm: 4200,
  depthMm: 3400,
  heightMm: 2600,
};
const PRESET = kitchenOf(PRESET_ROOM);

/** Where the owner's last kept column ends: the preset's 800 mm pantry stands past it (3400 to 4200 mm), and is the
 *  one column a shorter room takes away. */
const FREE_END_STARTS_MM = 3400;

function roomShortenedBy(shortenMm: number): DesignRoom {
  return { ...PRESET_ROOM, widthMm: PRESET_ROOM.widthMm - shortenMm };
}

function startMmOf(member: DesignPlacement): number {
  return member.alongMm - member.body.widthMm / 2;
}

function isInTheFreeEnd(member: DesignPlacement): boolean {
  return startMmOf(member) >= FREE_END_STARTS_MM;
}

describe("the preset the scenarios adapt", () => {
  it("leaves a free end of its own when a shorter room takes the pantry", () => {
    const past = PRESET.placements.filter(isInTheFreeEnd);

    // ADR 0193: the generator hangs a cabinet over the pantry, the column the shorter room takes away.
    expect(past.map(({ body }) => [body.buildId, body.widthMm])).toStrictEqual([
      ["tall-pantry", 800],
      ["wall-cabinet", 800],
    ]);
  });
});

describe("an adapted preset's remainder under the fill floor is taken by its last refill tile", () => {
  it.each([
    [10, 790],
    [100, 700],
    [101, 698],
    [190, 610],
  ])(
    "a room %i mm shorter: a %i mm tile (600 + r), flush, with its uppers",
    (shortenMm, tileWidthMm) => {
      const room = roomShortenedBy(shortenMm);
      const design = adaptedDesign(PRESET, room);

      const refill = design.placements.filter(isInTheFreeEnd);
      const runEndMm = floorRunsOf(room).A?.endMm;
      expect(
        refill.map(({ y0Mm, body }) => [y0Mm, body.widthMm]),
      ).toStrictEqual([
        [0, tileWidthMm],
        [WALL_ROW_Y0_MM, tileWidthMm],
        [TOP_ROW_Y0_MM, tileWidthMm],
      ]);
      for (const member of refill) {
        expect(member.alongMm + member.body.widthMm / 2).toBe(runEndMm);
      }
      expect(
        (design.emptyColumns ?? []).filter(
          ({ y0Mm, alongMm, widthMm }) =>
            y0Mm === 0 && alongMm - widthMm / 2 >= FREE_END_STARTS_MM,
        ),
      ).toStrictEqual([]);
    },
  );
});

function withoutTheAbsorb(preset: Design, room: DesignRoom): Design {
  const adapted = withoutThePresetRefillAbsorb(() => adapt(preset, room));
  if (!adapted.ok) throw new Error(`not offered: ${JSON.stringify(adapted)}`);
  return adapted.design;
}

function isBeforeTheFreeEnd(space: {
  readonly alongMm: number;
  readonly widthMm: number;
}): boolean {
  return space.alongMm - space.widthMm / 2 < FREE_END_STARTS_MM;
}

function outsideTheFreeEnd(design: Design) {
  return {
    placements: design.placements.filter((member) => !isInTheFreeEnd(member)),
    emptyColumns: (design.emptyColumns ?? []).filter(isBeforeTheFreeEnd),
    columnExtents: (design.columnExtents ?? []).filter(isBeforeTheFreeEnd),
  };
}

function withoutThePlacedSpace(design: Design): Design {
  return { ...design, placements: [], emptyColumns: [], columnExtents: [] };
}

describe("the control: without the absorb the same free end is a 600 mm tile and recorded empty space", () => {
  it("plans a 600 mm tile and leaves r as an empty column", () => {
    const room = roomShortenedBy(100);
    const design = withoutTheAbsorb(PRESET, room);

    expect(
      design.placements
        .filter(isInTheFreeEnd)
        .map(({ y0Mm, body }) => [y0Mm, body.widthMm]),
    ).toStrictEqual([
      [0, STORAGE_WIDTH_MM],
      [WALL_ROW_Y0_MM, STORAGE_WIDTH_MM],
      [TOP_ROW_Y0_MM, STORAGE_WIDTH_MM],
    ]);
    expect(
      (design.emptyColumns ?? [])
        .filter(({ y0Mm }) => y0Mm === 0)
        .filter(
          ({ alongMm, widthMm }) => alongMm - widthMm / 2 >= BARE_END_PAST_MM,
        )
        .map(({ alongMm, widthMm }) => [alongMm, widthMm]),
    ).toStrictEqual([[4050, 100]]);
  });
});

describe("the absorb touches the refill tile and nothing else the preset holds", () => {
  it.each([10, 100, 101, 190])(
    "a room %i mm shorter: everything before the free end equals the absorb-off preset",
    (shortenMm) => {
      const room = roomShortenedBy(shortenMm);

      expect(outsideTheFreeEnd(adaptedDesign(PRESET, room))).toStrictEqual(
        outsideTheFreeEnd(withoutTheAbsorb(PRESET, room)),
      );
    },
  );

  it("keeps the settings and room of the absorb-off preset", () => {
    const room = roomShortenedBy(100);
    const live = adaptedDesign(PRESET, room);
    const off = withoutTheAbsorb(PRESET, room);

    expect(withoutThePlacedSpace(live)).toStrictEqual(
      withoutThePlacedSpace(off),
    );
  });
});

describe("the run-end body is the owner's column: the remainder stays recorded empty space", () => {
  const OWNER_PRESET_ROOM: DesignRoom = { ...PRESET_ROOM, widthMm: 3000 };
  const OWNER_PRESET = kitchenOf(OWNER_PRESET_ROOM);

  it("leaves 100 mm bare, and the design as without the absorb", () => {
    const room = { ...OWNER_PRESET_ROOM, widthMm: 2900 };
    const live = adaptedDesign(OWNER_PRESET, room);
    const lastOwnerColumn = OWNER_PRESET.placements
      .filter(({ y0Mm }) => y0Mm === 0)
      .reduce((last, member) =>
        member.alongMm > last.alongMm ? member : last,
      );

    expect(live).toStrictEqual(withoutTheAbsorb(OWNER_PRESET, room));
    expect(
      live.placements.find(({ id }) => id === lastOwnerColumn.id),
    ).toBeUndefined();
    expect(
      (live.emptyColumns ?? [])
        .filter(({ y0Mm }) => y0Mm === 0)
        .map(({ alongMm, widthMm }) => [alongMm, widthMm]),
    ).toStrictEqual([[2850, 100]]);
  });
});

describe("the absorbing tile is built and saved like any tile", () => {
  const ROOM = roomShortenedBy(100);

  it("reloads to the design it was saved as", () => {
    const design = adaptedDesign(PRESET, ROOM);

    const reloaded = migrateDesign(
      CURRENT_SCHEMA_VERSION,
      JSON.parse(JSON.stringify(design)),
      buildKitchenLBodyCatalog(CABINET_DEPTH_MM),
    );

    expect(reloaded).toStrictEqual(design);
  });

  it("never calls setWidth", () => {
    vi.mocked(setWidth).mockClear();

    adaptedDesign(PRESET, ROOM);

    expect(setWidth).not.toHaveBeenCalled();
  });
});

describe("an adapted preset is offered wherever it was offered without the absorb", () => {
  const SHORTENINGS_MM = Array.from(
    { length: 121 },
    (_, step) => step * 10 - 600,
  );

  it.each([
    [
      "linear",
      { shape: "linear", widthMm: 4200, depthMm: 3400, heightMm: 2600 },
    ],
    ["L", { shape: "L", widthMm: 4400, depthMm: 3200, heightMm: 2600 }],
    [
      "U",
      {
        shape: "U",
        widthMm: 4900,
        depthMm: 3200,
        wallCMm: 3200,
        heightMm: 2600,
      },
    ],
  ] as const)(
    "%s: the offer is unchanged and only a 600 mm tile widens, by less than the floor",
    (_shape, presetRoom) => {
      const preset = kitchenOf(presetRoom);
      let widenedTiles = 0;

      for (const shortenMm of SHORTENINGS_MM) {
        const room = { ...presetRoom, widthMm: presetRoom.widthMm - shortenMm };
        const live = adapt(preset, room);
        const off = withoutThePresetRefillAbsorb(() => adapt(preset, room));

        expect(live.ok).toBe(off.ok);
        if (!live.ok || !off.ok) continue;
        widenedTiles += expectOnlyATileWidened(live.design, off.design);
      }

      expect(widenedTiles).toBeGreaterThan(0);
    },
  );
});

/** How many placements `live` has wider than `off`, after checking that is all that differs: the same bodies in
 *  the same order, and each wider one a 600 mm tile that grew by less than the floor. */
function expectOnlyATileWidened(live: Design, off: Design): number {
  expect(live.placements).toHaveLength(off.placements.length);
  let widened = 0;
  live.placements.forEach((member, index) => {
    const before = off.placements[index];
    expect(member.body.buildId).toBe(before?.body.buildId);
    if (member.body.widthMm === before?.body.widthMm) {
      expect(member).toStrictEqual(before);
      return;
    }
    expect(before?.body.widthMm).toBe(STORAGE_WIDTH_MM);
    expect(member.body.widthMm).toBeGreaterThan(STORAGE_WIDTH_MM);
    expect(member.body.widthMm).toBeLessThan(STORAGE_WIDTH_MM + FILL_FLOOR_MM);
    widened += 1;
  });
  return widened;
}
