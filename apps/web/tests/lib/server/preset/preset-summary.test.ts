import { KITCHEN_L_DESIGN, presetRoomOf } from "@lemnaria/configurator-domain";
import type { StoredPreset } from "@lemnaria/persistence";
import { describe, expect, it } from "vitest";

import { summariesOf } from "@/lib/server/preset/preset-summary";
import {
  presetImageRevisionOf,
  versionedPresetImagePath,
} from "@/preset/preset-summary-wire";

const A_PRESET_ID = "P00000000000000000001";

function aStoredPreset(contentRevision: number): StoredPreset {
  const { shape, walls, heightMm } = presetRoomOf(KITCHEN_L_DESIGN);
  return {
    id: A_PRESET_ID,
    shape,
    walls,
    heightMm,
    thumbnailType: "image/png",
    contentRevision,
    design: KITCHEN_L_DESIGN,
  };
}

describe("a listed preset's image address", () => {
  it.each([1, 2, 41, 2_147_483_647])(
    "carries the content revision %i as ?v=",
    (revision) => {
      const { summaries } = summariesOf([aStoredPreset(revision)]);

      expect(summaries.map((summary) => summary.imageUrl)).toEqual([
        `/api/presets/${A_PRESET_ID}/image?v=${String(revision)}`,
      ]);
    },
  );

  it("differs between two revisions of the same preset", () => {
    const [first] = summariesOf([aStoredPreset(1)]).summaries;
    const [second] = summariesOf([aStoredPreset(2)]).summaries;

    expect(first?.imageUrl).not.toBe(second?.imageUrl);
  });

  it("does not put the revision anywhere else on the wire", () => {
    const [summary] = summariesOf([aStoredPreset(5)]).summaries;

    expect(Object.keys(summary ?? {}).sort()).toEqual([
      "design",
      "heightMm",
      "id",
      "imageUrl",
      "nameFacts",
      "shape",
      "walls",
    ]);
  });
});

describe("the revision a received address names", () => {
  it("reads back what the server wrote", () => {
    expect(
      presetImageRevisionOf(
        versionedPresetImagePath(A_PRESET_ID, 9),
        A_PRESET_ID,
      ),
    ).toBe(9);
  });

  it.each([
    ["no version", `/api/presets/${A_PRESET_ID}/image`],
    ["a version of 0", `/api/presets/${A_PRESET_ID}/image?v=0`],
    ["a leading zero", `/api/presets/${A_PRESET_ID}/image?v=01`],
    ["a negative version", `/api/presets/${A_PRESET_ID}/image?v=-1`],
    ["a fraction", `/api/presets/${A_PRESET_ID}/image?v=1.5`],
    [
      "a version past the integer column",
      `/api/presets/${A_PRESET_ID}/image?v=2147483648`,
    ],
    ["more than ten digits", `/api/presets/${A_PRESET_ID}/image?v=00000000001`],
    ["a second parameter", `/api/presets/${A_PRESET_ID}/image?v=2&x=1`],
    ["another preset's address", `/api/presets/${"Q".repeat(21)}/image?v=2`],
    [
      "another origin",
      `https://example.test/api/presets/${A_PRESET_ID}/image?v=2`,
    ],
    ["a fragment", `/api/presets/${A_PRESET_ID}/image?v=2#x`],
    ["a value that is no text", 2],
  ])("refuses %s", (_name, imageUrl) => {
    expect(presetImageRevisionOf(imageUrl, A_PRESET_ID)).toBeUndefined();
  });
});
