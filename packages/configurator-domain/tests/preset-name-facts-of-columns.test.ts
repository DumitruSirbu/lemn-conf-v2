import { describe, expect, it } from "vitest";

import { KITCHEN_L_DESIGN } from "../src/fixtures/kitchen-l-design.js";
import {
  presetNameFactsOf,
  presetNameFactsOfColumns,
} from "../src/preset/preset-name-facts.js";
import { presetRoomOf } from "../src/preset/preset-candidate.js";
import { resolvedDefaultFinishOf } from "../src/resolved-finish.js";

describe("presetNameFactsOfColumns: the one place a preset's name facts are assembled", () => {
  it("lists the walls the room has, in the order A, B, C, and carries the shape and the finish", () => {
    const finish = { kind: "free-colour", value: "#336699" } as const;

    expect(
      presetNameFactsOfColumns({
        shape: "U",
        walls: { aMm: 4000, bMm: 2800, cMm: 3200 },
        finish,
      }),
    ).toEqual({ shape: "U", wallsMm: [4000, 2800, 3200], finish });
  });

  it("leaves out the walls a straight room does not have, and holds no finish when there is none", () => {
    expect(
      presetNameFactsOfColumns({
        shape: "linear",
        walls: { aMm: 3600 },
        finish: undefined,
      }),
    ).toEqual({ shape: "linear", wallsMm: [3600], finish: undefined });
  });

  it("gives, for a design's own columns, the facts of the design", () => {
    const { shape, walls } = presetRoomOf(KITCHEN_L_DESIGN);

    expect(
      presetNameFactsOfColumns({
        shape,
        walls,
        finish: resolvedDefaultFinishOf(KITCHEN_L_DESIGN),
      }),
    ).toEqual(presetNameFactsOf(KITCHEN_L_DESIGN));
  });
});
