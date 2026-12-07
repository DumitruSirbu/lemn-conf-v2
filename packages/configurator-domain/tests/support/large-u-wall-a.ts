// What a large U's wall A carries above its base (N3 revised 11): the hood over each hob and one top cabinet over each
// hood, nothing else. Written out from the rule and the catalogue's heights, so it calls none of the code it judges and
// shares no switch with the generator it is compared to.
import type { Design } from "../../src/index.js";

const WALL_ROW_Y0_MM = 1500;
const HOOD_HEIGHT_MM = 700;
const HOB_BUILD_ID_PREFIX = "base-hob";

/** The rows of wall A above the floor, as the placements show them: `[alongMm, y0Mm, buildId, widthMm]`, sorted. */
export function aboveTheBaseOnWallA(design: Design): readonly string[] {
  return design.placements
    .filter(({ wall, y0Mm }) => wall === "A" && y0Mm > 0)
    .map(({ alongMm, y0Mm, body }) =>
      JSON.stringify([alongMm, y0Mm, body.buildId, body.widthMm]),
    )
    .sort();
}

/** The rows a large U's wall A owes above its base in a room with a top row: a hood and its top cabinet over each hob. */
export function hoodsAndTheirTopsOverTheHobsOnWallA(
  design: Design,
): readonly string[] {
  return design.placements
    .filter(
      ({ wall, body }) =>
        wall === "A" && body.buildId.startsWith(HOB_BUILD_ID_PREFIX),
    )
    .flatMap(({ alongMm, body }) => [
      JSON.stringify([alongMm, WALL_ROW_Y0_MM, "hood", body.widthMm]),
      JSON.stringify([
        alongMm,
        WALL_ROW_Y0_MM + HOOD_HEIGHT_MM,
        "wall-cabinet",
        body.widthMm,
      ]),
    ])
    .sort();
}
