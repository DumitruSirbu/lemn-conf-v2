// Worlds in which a column stands over a corner leg, built the way the editor reaches them: by deleting and
// inserting through the commands, so the frozen map is the one a customer's session holds. The generator never
// builds one (its row over a leg is the corner's wall unit or a member-less column).
import { insertBody } from "../../src/commands/insert-body.js";
import { removePlacement } from "../../src/commands/remove-placement.js";
import type { DesignRoom } from "../../src/design.js";
import {
  buildKitchenLBodyCatalog,
  KITCHEN_L_DESIGN,
} from "../../src/fixtures/kitchen-l-design.js";
import {
  columnEndingAt,
  columnFrom,
  craftedWorld,
  STRADDLING_U_ROOM,
} from "./corner-jump-worlds.js";
import { createFakeProbe } from "./fake-probe.js";
import {
  advancedBy,
  generatedWorld,
  loadedWorld,
  MOVE_OCCURRED_AT,
  type MoveWorld,
} from "./move-world.js";

/** The seeded L with the dishwasher column's two bodies deleted, so a wall-only column stands over the X-leg at
 *  600..900 beside a member-less column at 0..600 that overlaps the leg. The validator reads no frozen map, so the
 *  document is valid. */
export function seededLWithAColumnOverTheLeg(): MoveWorld {
  const start = loadedWorld(KITCHEN_L_DESIGN, buildKitchenLBodyCatalog(600));
  return ["p8", "p15"].reduce((world, id) => deleted(world, id), start);
}

function deleted(world: MoveWorld, id: string): MoveWorld {
  const result = removePlacement({
    design: world.design,
    catalog: world.catalog,
    target: { kind: "placement", id },
    occurredAt: MOVE_OCCURRED_AT,
  });
  if (!result.ok) throw new Error(`${id} was not deleted`);
  return advancedBy(world, result);
}

/** The U whose back wall is `wallAMm` long, with a wall cabinet inserted into the wide member-less column over its
 *  right X-leg. An odd wall A leaves 1 mm unrecorded beside the leg, an even one none. */
export function uWithACabinetOverTheRightLeg(wallAMm: number): MoveWorld {
  const room: DesignRoom = {
    shape: "U",
    widthMm: wallAMm,
    depthMm: 3540,
    wallCMm: 3653,
    heightMm: 2600,
  };
  const world = generatedWorld(room, 600);
  const opening = widestWallRowOpeningOverTheRightLeg(world);
  const result = insertBody({
    design: world.design,
    catalog: world.catalog,
    columns: world.recordedColumns,
    voids: world.voids,
    target: { kind: "void", id: opening },
    buildId: "wall-cabinet",
    probe: createFakeProbe({ catalog: world.catalog }),
    occurredAt: MOVE_OCCURRED_AT,
  });
  if (!result.ok) throw new Error(JSON.stringify(result.reason));
  return advancedBy(world, result);
}

function widestWallRowOpeningOverTheRightLeg(world: MoveWorld): string {
  const emptyKeys = [...world.recordedColumns.entries()]
    .filter(
      ([key, column]) =>
        column.wall === "A" &&
        world.records.every((record) => record.col !== key) &&
        column.x * 1000 > world.design.room.widthMm / 2,
    )
    .sort(([, left], [, right]) => right.w - left.w);
  const key = emptyKeys[0]?.[0];
  const opening = world.voids.find(
    (candidate) =>
      key !== undefined &&
      JSON.stringify(candidate).includes(`"${key}"`) &&
      JSON.stringify(candidate).includes("wall"),
  );
  if (!opening) throw new Error("no wall-row opening over the right leg");
  return opening.id;
}

/** Where the right X-leg of `STRADDLING_U_ROOM` begins on wall A. */
export const STRADDLING_RIGHT_LEG_LEFT_EDGE_MM = 1927;

/** A 600 base S on wall A ending `separationMm` short of the right leg, the equal 600 partner P at the far edge of
 *  wall C, and a wall-only cabinet C abutting S and standing over the leg, overlapping neither S nor P. */
export function equalPairBesideACabinetOverTheRightLeg(
  separationMm: number,
): MoveWorld {
  const sRightMm = STRADDLING_RIGHT_LEG_LEFT_EDGE_MM - separationMm;
  return craftedWorld({
    room: STRADDLING_U_ROOM,
    columns: [
      columnEndingAt("S", "A", sRightMm, 600),
      columnFrom("P", "C", 900, 600),
      columnFrom("C", "A", sRightMm, 800, { base: undefined }),
    ],
    keepGaps: (gap) =>
      gap.wall === "A" && gap.alongMm - gap.widthMm / 2 >= sRightMm + 800,
  });
}
