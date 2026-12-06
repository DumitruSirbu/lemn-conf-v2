// ADR 0183: the declaration a catalogue row makes about the wall body over it, with one reader per fact. The depth fact
// (decision 4, wave W3a) is a sibling of the generation fact, never a second meaning of it (Amendment A).
import { describe, expect, it } from "vitest";

import { buildInsertableBodyDefinitions } from "../src/catalog.js";
import { buildKitchenLBodyCatalog } from "../src/fixtures/kitchen-l-design.js";
import { WALL_ROW_Y0_MM } from "../src/generation/upper-policy.js";
import {
  A_WALL_BODY_IS_OWED_AND_BUILT_DEEP_OVER_IT,
  A_WALL_BODY_IS_OWED_OVER_IT,
  declaresADeepWallBodyOver,
  isAWallBodyOwedOver,
  type WallBodyOverIt,
} from "../src/wall-body-over-it.js";

const DEPTH_ONLY: WallBodyOverIt = {
  isOwedByGeneration: false,
  isBuiltToTheDeepestCabinetDepth: true,
};
const GENERATION_ONLY: WallBodyOverIt = {
  isOwedByGeneration: true,
  isBuiltToTheDeepestCabinetDepth: false,
};

describe("the two facts of the declaration are independent", () => {
  it("reads the depth fact without the generation fact, and the other way round", () => {
    expect(declaresADeepWallBodyOver({ wallBodyOverIt: DEPTH_ONLY })).toBe(
      true,
    );
    expect(isAWallBodyOwedOver({ wallBodyOverIt: DEPTH_ONLY })).toBe(false);
    expect(declaresADeepWallBodyOver({ wallBodyOverIt: GENERATION_ONLY })).toBe(
      false,
    );
    expect(isAWallBodyOwedOver({ wallBodyOverIt: GENERATION_ONLY })).toBe(true);
  });

  it("states both facts for the freestanding fridge", () => {
    expect(A_WALL_BODY_IS_OWED_AND_BUILT_DEEP_OVER_IT).toEqual({
      isOwedByGeneration: true,
      isBuiltToTheDeepestCabinetDepth: true,
    });
  });

  // ADR 0193 decision 2: a full-height column is owed a body too, built at the kitchen's own depth.
  it("states only the generation fact for a full-height column", () => {
    expect(A_WALL_BODY_IS_OWED_OVER_IT).toEqual({
      isOwedByGeneration: true,
      isBuiltToTheDeepestCabinetDepth: false,
    });
  });

  it("reads an absent declaration and an absent row as no", () => {
    expect(declaresADeepWallBodyOver(undefined)).toBe(false);
    expect(declaresADeepWallBodyOver({})).toBe(false);
  });
});

describe("the depth fact is declared on both freestanding fridge rows and on no other", () => {
  it("in the shipped catalogue and in the seeded one, at every declared cabinet depth", () => {
    for (const cabinetDepthMm of [600, 700]) {
      for (const catalog of [
        new Map(buildInsertableBodyDefinitions(cabinetDepthMm)),
        buildKitchenLBodyCatalog(cabinetDepthMm),
      ]) {
        const declaring = [...catalog]
          .filter(([, definition]) => declaresADeepWallBodyOver(definition))
          .map(([buildId, definition]) => [buildId, definition.kind]);

        expect(declaring.length).toBeGreaterThanOrEqual(1);
        expect(
          declaring.every(([, kind]) => kind === "fridge_freestanding"),
        ).toBe(true);
        // ADR 0193: the freestanding fridge rows are owed a body AND build it deep; the columns are owed one and do
        // not, so the deep rows are among the owed rows rather than equal to them.
        const owing = [...catalog]
          .filter(([, definition]) => isAWallBodyOwedOver(definition))
          .map(([buildId]) => buildId);
        for (const [buildId] of declaring) {
          expect(owing, buildId).toContain(buildId);
        }
      }
    }
  });

  it("names exactly `fridge-free` in the shipped rows and both fridge rows in the seeded catalogue", () => {
    const declares = (catalog: ReadonlyMap<string, object>) =>
      [...catalog]
        .filter(([, definition]) => declaresADeepWallBodyOver(definition))
        .map(([buildId]) => buildId)
        .sort();

    expect(declares(new Map(buildInsertableBodyDefinitions(600)))).toEqual([
      "fridge-free",
    ]);
    expect(declares(buildKitchenLBodyCatalog(600))).toEqual([
      "fridge-free",
      "fridge-free-700",
    ]);
  });
});

// ADR 0193 decision 2: the declaration is made once per full-height row, so a row added later is owed its body by
// declaring it, and one that forgets fails here rather than silently leaving an empty opening. This is the only
// guard for `tall-fridge-housing`, which generation never places.
describe("every full-height row of the shipped catalogue is owed a wall body, and only the freestanding fridge builds it deep", () => {
  const FULL_HEIGHT_ROWS = [
    "tall-pantry",
    "tall-oven-tower",
    "tall-fridge-housing",
    "fridge-free",
  ];

  for (const cabinetDepthMm of [600, 700]) {
    const catalog = new Map(buildInsertableBodyDefinitions(cabinetDepthMm));
    const fullHeightRows = [...catalog].filter(
      ([, definition]) => (definition.nominalHeightMm ?? 0) > WALL_ROW_Y0_MM,
    );

    it(`reads the full-height rows off their declared top at ${String(cabinetDepthMm)} mm, and finds the four known`, () => {
      expect(fullHeightRows.map(([buildId]) => buildId).sort()).toEqual(
        [...FULL_HEIGHT_ROWS].sort(),
      );
    });

    it(`declares a wall body owed on every one of them at ${String(cabinetDepthMm)} mm`, () => {
      for (const [buildId, definition] of fullHeightRows) {
        expect(isAWallBodyOwedOver(definition), buildId).toBe(true);
      }
    });

    it(`declares the deep arm on the freestanding fridge alone at ${String(cabinetDepthMm)} mm`, () => {
      expect(
        fullHeightRows
          .filter(([, definition]) => declaresADeepWallBodyOver(definition))
          .map(([buildId]) => buildId),
      ).toEqual(["fridge-free"]);
    });

    it(`owes no wall body over a row that stops at the wall row's floor at ${String(cabinetDepthMm)} mm`, () => {
      for (const [buildId, definition] of catalog) {
        if ((definition.nominalHeightMm ?? 0) > WALL_ROW_Y0_MM) continue;
        expect(isAWallBodyOwedOver(definition), buildId).toBe(false);
      }
    });
  }
});
