// Which presets a room is offered, and in what order, does not depend on whether a refill tile may take a remainder
// (ADR 0109 Amendment A2 and A4; ADR 0167 Amendment C). `matchPresets` never reads the adaptation, and
// `evaluatePresetOffers` offers the same presets in the same order with the same removals and the same
// "nothing changed" flag; only the width a refill tile is declared at differs, by less than the fill floor.
import { describe, expect, it, vi } from "vitest";

import {
  evaluatePresetOffers,
  matchPresets,
  presetRoomOf,
  type DesignRoom,
  type PresetOffer,
} from "../../src/index.js";
import {
  ADAPTED_AT,
  FILL_FLOOR_MM,
  generatedKitchen,
} from "../support/adapted-preset-kitchens.js";
import { createFakeProbeFactory } from "../support/fake-probe.js";
import { withoutThePresetRefillAbsorb } from "../support/preset-refill-absorb-switch.js";

vi.mock("../../src/preset/refill-tile-absorb.js", async (importOriginal) => {
  const { withTheRefillTileAbsorbSwitchable } = await import(
    "../support/preset-refill-absorb-switch.js"
  );
  return withTheRefillTileAbsorbSwitchable(await importOriginal());
});

const PRESET_ROOMS: readonly DesignRoom[] = [
  { shape: "linear", widthMm: 4200, depthMm: 3400, heightMm: 2600 },
  { shape: "linear", widthMm: 3300, depthMm: 3400, heightMm: 2400 },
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

const STORED = PRESET_ROOMS.map((room, index) => {
  const design = generatedKitchen(room);
  return { id: `preset-${String(index)}`, ...presetRoomOf(design), design };
});

function roomsOf(shape: DesignRoom["shape"]): readonly DesignRoom[] {
  const rooms: DesignRoom[] = [];
  const stepMm = shape === "linear" ? 11 : 53;
  for (let widthMm = 2800; widthMm <= 5900; widthMm += stepMm) {
    if (shape === "linear") {
      rooms.push({ shape, widthMm, depthMm: 3400, heightMm: 2600 });
      continue;
    }
    for (let depthMm = 2200; depthMm <= 3800; depthMm += 211) {
      rooms.push(
        shape === "L"
          ? { shape, widthMm, depthMm, heightMm: 2600 }
          : { shape, widthMm, depthMm, wallCMm: depthMm, heightMm: 2600 },
      );
    }
  }
  return rooms;
}

function offersFor(
  room: DesignRoom,
): readonly PresetOffer<(typeof STORED)[number]>[] {
  return evaluatePresetOffers({
    room,
    presets: STORED,
    occurredAt: ADAPTED_AT,
    probeAt: createFakeProbeFactory(),
  });
}

describe.each(["linear", "L", "U"] as const)(
  "%s rooms across the window of the stored presets",
  (shape) => {
    it("are offered the same presets in the same order, with the same removals, and a tile's declared width differs only by less than the fill floor", () => {
      let offered = 0;
      let widenedTiles = 0;

      for (const room of roomsOf(shape)) {
        const live = offersFor(room);
        const off = withoutThePresetRefillAbsorb(() => offersFor(room));

        const label = JSON.stringify(room);
        expect(
          live.map(({ preset }) => preset.id),
          label,
        ).toStrictEqual(off.map(({ preset }) => preset.id));
        live.forEach((offer, index) => {
          const before = off[index];
          expect(offer.changes.removed, label).toStrictEqual(
            before?.changes.removed,
          );
          expect(offer.changes.isUnchanged, label).toBe(
            before?.changes.isUnchanged,
          );
          expect(offer.changes.droppedCornerPieceCount, label).toBe(
            before?.changes.droppedCornerPieceCount,
          );
          expect(offer.changes.added, label).toHaveLength(
            before?.changes.added.length ?? -1,
          );
          offer.changes.added.forEach((added, addedIndex) => {
            const was = before?.changes.added[addedIndex];
            expect({ ...added, widthMm: 0 }, label).toStrictEqual({
              ...was,
              widthMm: 0,
            });
            const growthMm = added.widthMm - (was?.widthMm ?? 0);
            expect(growthMm, label).toBeGreaterThanOrEqual(0);
            expect(growthMm, label).toBeLessThan(FILL_FLOOR_MM);
            if (growthMm > 0) widenedTiles += 1;
          });
          offered += 1;
        });
      }

      expect(offered).toBeGreaterThan(50);
      expect(widenedTiles).toBeGreaterThan(0);
    });
  },
);

describe("the window", () => {
  it("is matched by the preset's saved walls alone, so the absorb cannot change which presets match", () => {
    for (const room of PRESET_ROOMS.flatMap((preset) =>
      roomsOf(preset.shape).slice(0, 40),
    )) {
      const live = matchPresets(presetRoomOf({ room }), STORED).map(
        ({ id }) => id,
      );
      const off = withoutThePresetRefillAbsorb(() =>
        matchPresets(presetRoomOf({ room }), STORED).map(({ id }) => id),
      );

      expect(live).toStrictEqual(off);
    }
  });
});
