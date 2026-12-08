// What the customer's side of an adapted preset sees (ADR 0193 decision 6, the owner's ruling that the tops are not
// mentioned): the tops are never a change the adaptation declares, so Step 1's list, its order and its changes are what
// they were; the stored preset is never written; and *Select* writes a design that keeps the tops when it is reloaded.
import { describe, expect, it, vi } from "vitest";

import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  evaluatePresetOffers,
  presetRoomOf,
  validateDesignForCatalog,
  type Design,
  type DesignRoom,
  type PresetOffer,
} from "../../src/index.js";
import {
  CURRENT_SCHEMA_VERSION,
  migrateDesign,
} from "../../src/migrate-design.js";
import {
  ADAPTED_AT,
  adaptedOrThrow,
  generatedKitchen,
} from "../support/adapted-preset-kitchens.js";
import { createFakeProbeFactory } from "../support/fake-probe.js";
import { deepFrozen } from "../support/preset-tops-oracles.js";
import {
  bodiesOwedATopIn,
  placementsDifferingBetween,
  required,
  savedWithoutAnyTop,
} from "../support/preset-tops.js";
import { withoutThePresetTops } from "../support/preset-tops-switch.js";

vi.mock("../../src/preset/over-tall-tops.js", async (importOriginal) => {
  const { withTheTopsStepSwitchable } = await import(
    "../support/preset-tops-switch.js"
  );
  return withTheTopsStepSwitchable(await importOriginal());
});

const PRESET_ROOMS: readonly DesignRoom[] = [
  { shape: "linear", widthMm: 4200, depthMm: 3400, heightMm: 2600 },
  { shape: "linear", widthMm: 3300, depthMm: 3400, heightMm: 2900 },
  { shape: "L", widthMm: 4400, depthMm: 3200, heightMm: 2600 },
  {
    shape: "L",
    widthMm: 3800,
    depthMm: 2600,
    heightMm: 2600,
    cornerDirection: "right",
  },
  { shape: "U", widthMm: 5200, depthMm: 2200, wallCMm: 2200, heightMm: 2600 },
  { shape: "U", widthMm: 4900, depthMm: 3200, wallCMm: 3200, heightMm: 2600 },
];
const CEILINGS_MM = [2500, 2599, 2600, 2900] as const;
const CHANGE_FIELDS = [
  "added",
  "droppedCornerPieceCount",
  "isUnchanged",
  "removed",
];

interface StoredPreset {
  readonly id: string;
  readonly shape: DesignRoom["shape"];
  readonly walls: ReturnType<typeof presetRoomOf>["walls"];
  readonly heightMm: number;
  readonly design: Design;
}

/** Presets as the author saved them before the tops: the stored rows these tests must leave exactly as they are. */
function storedPresets(): readonly StoredPreset[] {
  return PRESET_ROOMS.map((room, index) => {
    const design = savedWithoutAnyTop(generatedKitchen(room));
    return { id: `preset-${String(index)}`, ...presetRoomOf(design), design };
  });
}

function offersFor(
  room: DesignRoom,
  presets: readonly StoredPreset[],
): readonly PresetOffer<StoredPreset>[] {
  return evaluatePresetOffers({
    room,
    presets,
    occurredAt: ADAPTED_AT,
    probeAt: createFakeProbeFactory(),
  });
}

/** Rooms across the windows of `PRESET_ROOMS`, at each ceiling the rule is sensitive to. */
function roomsAcrossTheWindows(): readonly DesignRoom[] {
  const rooms: DesignRoom[] = [];
  for (const heightMm of CEILINGS_MM) {
    for (const widthMm of [3300, 3700, 4200, 4700, 5100]) {
      rooms.push({ shape: "linear", widthMm, depthMm: 3400, heightMm });
      for (const depthMm of [2400, 3000, 3500]) {
        rooms.push({ shape: "L", widthMm, depthMm, heightMm });
        rooms.push({
          shape: "U",
          widthMm,
          depthMm,
          wallCMm: depthMm,
          heightMm,
        });
      }
    }
  }
  return rooms;
}

describe("Step 1's list for a room", () => {
  const presets = storedPresets();

  it("offers the same presets in the same order with the same four changes, whether or not the tops are hung", () => {
    let offers = 0;
    let withMoreCabinets = 0;

    for (const room of roomsAcrossTheWindows()) {
      const live = offersFor(room, presets);
      const off = withoutThePresetTops(() => offersFor(room, presets));
      const label = JSON.stringify(room);

      expect(
        live.map(({ preset }) => preset.id),
        label,
      ).toEqual(off.map(({ preset }) => preset.id));
      live.forEach((offer, index) => {
        expect(offer.changes, label).toStrictEqual(off[index]?.changes);
        expect(Object.keys(offer.changes).sort(), label).toEqual(CHANGE_FIELDS);
        offers += 1;
        if (
          offer.design.placements.length >
          (off[index]?.design.placements.length ?? 0)
        ) {
          withMoreCabinets += 1;
        }
      });
    }

    expect(offers).toBeGreaterThan(40);
    expect(withMoreCabinets).toBeGreaterThan(20);
  });

  it("calls a preset that needs no change unchanged although it is given tops, so it still comes first", () => {
    const room = required(PRESET_ROOMS[0], "the first preset room");
    const own = required(offersFor(room, presets.slice(0, 1))[0], "an offer");
    const off = required(
      withoutThePresetTops(() => offersFor(room, presets.slice(0, 1)))[0],
      "an offer without the tops",
    );

    expect(own.changes.isUnchanged).toBe(true);
    expect(own.changes.added).toEqual([]);
    expect(
      placementsDifferingBetween(own.design, off.design).onlyInDesign.length,
    ).toBeGreaterThan(0);
  });
});

describe("a stored preset that is read, adapted and selected", () => {
  it("is byte-identical afterwards, and the design that is selected is a document of its own", () => {
    const presets = deepFrozen(storedPresets());
    const before = JSON.stringify(presets);
    let selected = 0;

    for (const room of roomsAcrossTheWindows()) {
      for (const offer of offersFor(room, presets)) {
        expect(offer.design).not.toBe(offer.preset.design);
        selected += 1;
      }
    }

    expect(selected).toBeGreaterThan(40);
    expect(JSON.stringify(presets)).toBe(before);
  });
});

describe("the design that Select writes", () => {
  const presets = storedPresets();
  const room = required(PRESET_ROOMS[0], "the first preset room");
  const offer = required(offersFor(room, presets.slice(0, 1))[0], "an offer");
  const off = required(
    withoutThePresetTops(() => offersFor(room, presets.slice(0, 1)))[0],
    "an offer without the tops",
  );

  it("holds the tops", () => {
    expect(bodiesOwedATopIn(offer.design).length).toBeGreaterThan(0);
    expect(offer.design.placements.length).toBeGreaterThan(
      off.design.placements.length,
    );
  });

  it("keeps them when it is reloaded, and validates with the issues it had without them", () => {
    const written = offer.design;
    const catalog = buildKitchenLBodyCatalog(cabinetDepthMmOf(written));

    const reloaded = migrateDesign(
      CURRENT_SCHEMA_VERSION,
      JSON.parse(JSON.stringify(written)),
      catalog,
    );

    expect(reloaded).toStrictEqual(written);
    expect(validateDesignForCatalog(reloaded, catalog)).toEqual(
      validateDesignForCatalog(off.design, catalog),
    );
    expect(validateDesignForCatalog(reloaded, catalog)).toEqual([]);
  });
});

describe("the design that Select writes for a preset saved under a lower ceiling than the room's", () => {
  const SAVED_UNDER_MM = 2450;
  const savedUnder: DesignRoom = {
    shape: "linear",
    widthMm: 4600,
    depthMm: 3400,
    heightMm: SAVED_UNDER_MM,
  };
  const taller: DesignRoom = { ...savedUnder, heightMm: 2900 };

  it.each([600, 700])(
    "holds its raised tops through a reload, and validates clean, at a %i mm cabinet depth",
    (depthMm) => {
      const preset = savedWithoutAnyTop(generatedKitchen(savedUnder, depthMm));
      const written = adaptedOrThrow(preset, taller).design;
      const off = withoutThePresetTops(() => adaptedOrThrow(preset, taller));
      const catalog = buildKitchenLBodyCatalog(cabinetDepthMmOf(written));

      const reloaded = migrateDesign(
        CURRENT_SCHEMA_VERSION,
        JSON.parse(JSON.stringify(written)),
        catalog,
      );

      expect(cabinetDepthMmOf(written)).toBe(depthMm);
      expect(written.placements.length).toBeGreaterThan(
        off.design.placements.length,
      );
      expect(
        (written.columnExtents ?? []).some(
          ({ topMm }) => topMm > SAVED_UNDER_MM,
        ),
      ).toBe(true);
      expect(reloaded).toStrictEqual(written);
      expect(validateDesignForCatalog(reloaded, catalog)).toEqual([]);
    },
  );
});
