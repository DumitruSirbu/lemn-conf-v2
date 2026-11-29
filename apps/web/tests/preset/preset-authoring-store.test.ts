import type { DesignId } from "@lemnaria/configurator-domain";
import { beforeEach, describe, expect, it } from "vitest";

import { usePresetAuthoring } from "@/preset/preset-authoring-store";

const TARGET = {
  id: "preset-under-update",
  position: 2,
  contentRevision: 5,
  thumbnailUrl: "/api/staff/presets/preset-under-update/image?v=5",
};

beforeEach(() => {
  usePresetAuthoring.setState(usePresetAuthoring.getInitialState());
});

describe("usePresetAuthoring", () => {
  it("holds the update target with its content revision for the design it was recorded for", () => {
    usePresetAuthoring.getState().record({
      designId: "design-a" as DesignId,
      canAuthorPresets: true,
      presetToUpdate: TARGET,
    });

    expect(usePresetAuthoring.getState()).toMatchObject({
      designId: "design-a",
      presetToUpdate: { id: "preset-under-update", contentRevision: 5 },
    });
  });

  it("replaces a design's target with the next design's answer, so it never carries over", () => {
    const { record } = usePresetAuthoring.getState();
    record({
      designId: "design-a" as DesignId,
      canAuthorPresets: true,
      presetToUpdate: TARGET,
    });

    record({
      designId: "design-b" as DesignId,
      canAuthorPresets: true,
      presetToUpdate: null,
    });

    expect(usePresetAuthoring.getState()).toMatchObject({
      designId: "design-b",
      presetToUpdate: null,
    });
  });
});
