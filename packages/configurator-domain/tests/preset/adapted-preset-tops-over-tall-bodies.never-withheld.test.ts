// The tops an adapted preset is given over its tall bodies are never a reason not to offer it (ADR 0193 decision 6): a
// preset that can be offered without them is offered with whatever tops can be hung, and without them where hanging
// them fails. Judged against the same adaptation with the step switched off (`withoutThePresetTops`).
import { describe, expect, it, vi } from "vitest";

import {
  buildKitchenLBodyCatalog,
  cabinetDepthMmOf,
  evaluatePresetOffers,
  KITCHEN_L_DESIGN,
  presetRoomOf,
  type Design,
  type DesignRoom,
  type PresetOffer,
} from "../../src/index.js";
import { withTheTopsHung } from "../../src/preset/over-tall-tops.js";
import { loadPresetWorld } from "../../src/preset/preset-world.js";
import {
  ADAPTED_AT,
  adaptedOrThrow,
  adaptTo,
  generatedKitchen,
} from "../support/adapted-preset-kitchens.js";
import { createFakeProbeFactory } from "../support/fake-probe.js";
import { required, savedWithoutAnyTop } from "../support/preset-tops.js";
import {
  withoutThePresetTops,
  withThePresetTopsFailing,
} from "../support/preset-tops-switch.js";

vi.mock("../../src/preset/over-tall-tops.js", async (importOriginal) => {
  const { withTheTopsStepSwitchable } = await import(
    "../support/preset-tops-switch.js"
  );
  return withTheTopsStepSwitchable(await importOriginal());
});

const SEEDED_L_PLACEMENT_COUNT = 26;
const LINEAR_ROOM: DesignRoom = {
  shape: "linear",
  widthMm: 4600,
  depthMm: 3400,
  heightMm: 2600,
};

interface StoredPreset {
  readonly id: string;
  readonly shape: DesignRoom["shape"];
  readonly walls: ReturnType<typeof presetRoomOf>["walls"];
  readonly heightMm: number;
  readonly design: Design;
}

function offersFor(
  room: DesignRoom,
  design: Design,
): readonly PresetOffer<StoredPreset>[] {
  const preset: StoredPreset = {
    id: "stored",
    ...presetRoomOf(design),
    design,
  };
  return evaluatePresetOffers({
    room,
    presets: [preset],
    occurredAt: ADAPTED_AT,
    probeAt: createFakeProbeFactory(),
  });
}

describe("the seeded L kitchen, whose fridge row declares a wall body over it and no height", () => {
  const room = KITCHEN_L_DESIGN.room;

  it("is offered as a stored preset in its own room, exactly as it is offered without the step", () => {
    const live = offersFor(room, KITCHEN_L_DESIGN);
    const off = withoutThePresetTops(() => offersFor(room, KITCHEN_L_DESIGN));

    expect(room).toEqual({
      shape: "L",
      widthMm: 3560,
      depthMm: 2920,
      heightMm: 2600,
    });
    expect(live).toHaveLength(1);
    expect(required(live[0], "an offer").design.placements).toHaveLength(
      SEEDED_L_PLACEMENT_COUNT,
    );
    expect(required(live[0], "an offer").design).toStrictEqual(
      required(off[0], "an offer without the step").design,
    );
  });
});

describe("the step itself, handed the seeded L kitchen", () => {
  it("adds nothing over the fridge whose row declares no height, and does not throw", () => {
    const world = loadPresetWorld({
      design: KITCHEN_L_DESIGN,
      catalog: buildKitchenLBodyCatalog(cabinetDepthMmOf(KITCHEN_L_DESIGN)),
    });

    const hung = createFakeProbeFactory()(
      cabinetDepthMmOf(KITCHEN_L_DESIGN),
    ).use((probe) => withTheTopsHung(world, { probe, occurredAt: ADAPTED_AT }));

    expect(hung.design.placements).toStrictEqual(KITCHEN_L_DESIGN.placements);
  });
});

describe("a preset whose tops cannot be hung", () => {
  const preset = savedWithoutAnyTop(generatedKitchen(LINEAR_ROOM));
  const off = withoutThePresetTops(() => adaptTo(preset, LINEAR_ROOM));

  it("is given tops when nothing stands in the way, which is what the cases below take away", () => {
    const live = adaptedOrThrow(preset, LINEAR_ROOM);
    const withoutTheStep = withoutThePresetTops(() =>
      adaptedOrThrow(preset, LINEAR_ROOM),
    );

    expect(live.design.placements.length).toBeGreaterThan(
      withoutTheStep.design.placements.length,
    );
  });

  it.each(["throwing", "unholdable"] as const)(
    "is still offered, as it is offered without the step, when the step is %s",
    (how) => {
      const failing = withThePresetTopsFailing(how, () =>
        adaptTo(preset, LINEAR_ROOM),
      );

      expect(off.ok).toBe(true);
      expect(failing).toStrictEqual(off);
    },
  );

  it.each(["throwing", "unholdable"] as const)(
    "is listed among the offers for its room when the step is %s",
    (how) => {
      const live = offersFor(LINEAR_ROOM, preset);
      const failing = withThePresetTopsFailing(how, () =>
        offersFor(LINEAR_ROOM, preset),
      );
      const withoutStep = withoutThePresetTops(() =>
        offersFor(LINEAR_ROOM, preset),
      );

      expect(live).toHaveLength(1);
      expect(failing).toStrictEqual(withoutStep);
    },
  );
});
