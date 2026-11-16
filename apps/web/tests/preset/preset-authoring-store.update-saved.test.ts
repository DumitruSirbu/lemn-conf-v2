// What a stored update, a block and a later read do to the authoring store's answer.
import type { DesignId } from "@lemnaria/configurator-domain";
import { beforeEach, describe, expect, it } from "vitest";

import {
  presetToUpdateNow,
  updateBlockOf,
  usePresetAuthoring,
} from "@/preset/preset-authoring-store";
import { staffPresetImageUrl } from "@/staff/staff-preset-wire";

const DESIGN_ID = "design-under-update" as DesignId;
const OTHER_DESIGN_ID = "another-design" as DesignId;

const TARGET = {
  id: "preset-1",
  typedName: "Old name",
  position: 2,
  contentRevision: 3,
  thumbnailUrl: staffPresetImageUrl("preset-1", 3),
};

beforeEach(() => {
  usePresetAuthoring.setState(usePresetAuthoring.getInitialState());
});

function recordTarget(presetToUpdate: typeof TARGET | null): void {
  usePresetAuthoring.getState().record({
    designId: DESIGN_ID,
    canAuthorPresets: true,
    presetToUpdate,
  });
}

describe("recordUpdateSaved", () => {
  it("moves the target to the new revision, rebuilds the picture address from it and keeps the rest", () => {
    recordTarget(TARGET);

    usePresetAuthoring.getState().recordUpdateSaved({
      designId: DESIGN_ID,
      contentRevision: 4,
      typedName: "New name",
    });

    expect(presetToUpdateNow(DESIGN_ID)).toEqual({
      id: "preset-1",
      typedName: "New name",
      position: 2,
      contentRevision: 4,
      thumbnailUrl: staffPresetImageUrl("preset-1", 4),
    });
  });

  it("drops the old name when the new one is absent", () => {
    recordTarget(TARGET);

    usePresetAuthoring
      .getState()
      .recordUpdateSaved({ designId: DESIGN_ID, contentRevision: 4 });

    expect(presetToUpdateNow(DESIGN_ID)).not.toHaveProperty("typedName");
  });

  it("changes nothing for a design the answer was not given for", () => {
    recordTarget(TARGET);

    usePresetAuthoring
      .getState()
      .recordUpdateSaved({ designId: OTHER_DESIGN_ID, contentRevision: 4 });

    expect(presetToUpdateNow(DESIGN_ID)).toEqual(TARGET);
  });

  it("invents no target where the server named none", () => {
    recordTarget(null);

    usePresetAuthoring
      .getState()
      .recordUpdateSaved({ designId: DESIGN_ID, contentRevision: 4 });

    expect(presetToUpdateNow(DESIGN_ID)).toBeNull();
  });
});

describe("blockUpdate", () => {
  it("holds the refusal for its design until a new answer is recorded", () => {
    recordTarget(TARGET);

    usePresetAuthoring.getState().blockUpdate(DESIGN_ID, "presetChanged");

    expect(updateBlockOf(usePresetAuthoring.getState(), DESIGN_ID)).toBe(
      "presetChanged",
    );
    recordTarget({ ...TARGET, contentRevision: 4 });
    expect(updateBlockOf(usePresetAuthoring.getState(), DESIGN_ID)).toBeNull();
  });

  it("answers for no other design, and blocks no other design", () => {
    recordTarget(TARGET);

    usePresetAuthoring.getState().blockUpdate(OTHER_DESIGN_ID, "roomDiffers");

    expect(updateBlockOf(usePresetAuthoring.getState(), DESIGN_ID)).toBeNull();
    usePresetAuthoring.getState().blockUpdate(DESIGN_ID, "roomDiffers");
    expect(
      updateBlockOf(usePresetAuthoring.getState(), OTHER_DESIGN_ID),
    ).toBeNull();
  });
});

describe("record", () => {
  it("keeps the larger revision of the same preset, so a late read cannot undo a bump", () => {
    recordTarget(TARGET);
    usePresetAuthoring
      .getState()
      .recordUpdateSaved({ designId: DESIGN_ID, contentRevision: 4 });

    recordTarget(TARGET);

    expect(presetToUpdateNow(DESIGN_ID)?.contentRevision).toBe(4);
  });

  it("keeps a block that a staler read does not lift", () => {
    recordTarget(TARGET);
    usePresetAuthoring
      .getState()
      .recordUpdateSaved({ designId: DESIGN_ID, contentRevision: 4 });
    usePresetAuthoring.getState().blockUpdate(DESIGN_ID, "presetChanged");

    recordTarget(TARGET);

    expect(updateBlockOf(usePresetAuthoring.getState(), DESIGN_ID)).toBe(
      "presetChanged",
    );
  });

  it("takes a read of a larger revision, a different preset or no target as the new answer", () => {
    recordTarget(TARGET);
    recordTarget({ ...TARGET, contentRevision: 9 });
    expect(presetToUpdateNow(DESIGN_ID)?.contentRevision).toBe(9);

    recordTarget({ ...TARGET, id: "preset-2", contentRevision: 1 });
    expect(presetToUpdateNow(DESIGN_ID)?.id).toBe("preset-2");

    recordTarget(null);
    expect(presetToUpdateNow(DESIGN_ID)).toBeNull();
  });
});

describe("presetToUpdateNow", () => {
  it("answers only for the design the target was named for", () => {
    recordTarget(TARGET);

    expect(presetToUpdateNow(DESIGN_ID)).toEqual(TARGET);
    expect(presetToUpdateNow(OTHER_DESIGN_ID)).toBeNull();
  });
});
