// Rooms for the corner-jump tests: a generated L or U whose corner pieces are kept and whose every other column is
// laid out by hand, so a witness reads as the geometry it names. The corner pieces come from the real generator, at
// the depth asked, so the assembly stands where it stands in a customer's room (900 and 900 at depth 600, 900 and
// 1000 at depth 700). Nothing else of the generated kitchen is kept, which leaves each column's width, neighbours and
// gaps the test's own.
import { moveColumn } from "../../src/commands/move-column.js";
import type { MoveSide } from "../../src/commands/rejection.js";
import type {
  Design,
  DesignPlacement,
  DesignRoom,
  DesignWall,
} from "../../src/design.js";
import { withFrozenMap } from "../../src/void-engine.js";
import {
  placementsOf,
  type FixtureColumn,
  type Level,
} from "./move-fixtures.js";
import {
  generatedWorld,
  loadedWorld,
  MOVE_OCCURRED_AT,
  type MoveWorld,
} from "./move-world.js";

export const CRAFTED_L_ROOM: DesignRoom = {
  shape: "L",
  widthMm: 3600,
  depthMm: 2400,
  heightMm: 2600,
};

/** A U whose right X-leg stands at 2700..3600 on wall A. */
export const CRAFTED_U_ROOM: DesignRoom = {
  shape: "U",
  widthMm: 3600,
  depthMm: 2600,
  wallCMm: 2800,
  heightMm: 2600,
};

/** A large U: its three walls total 12 000 mm, past the generator's 10 000 mm threshold (`LARGE_U_TOTAL_MM`), where
 *  it keeps only a hood and its top in wall A's upper rows (ADR 0193 decision 5). The plan's "wall A of 10 000 mm and
 *  over" reads the threshold as wall A alone, which no approved room reaches; the threshold is the total. */
export const LARGE_U_ROOM: DesignRoom = {
  shape: "U",
  widthMm: 6000,
  depthMm: 3000,
  wallCMm: 3000,
  heightMm: 2600,
};

/** The odd-width U of the plan's first witness: 1 mm stands unrecorded beside the right X-leg. */
export const ODD_U_ROOM: DesignRoom = {
  shape: "U",
  widthMm: 3651,
  depthMm: 2653,
  wallCMm: 2777,
  heightMm: 2600,
};

/** The U whose upper-row gaps straddle the right X-leg. */
export const STRADDLING_U_ROOM: DesignRoom = {
  shape: "U",
  widthMm: 2827,
  depthMm: 3540,
  wallCMm: 3653,
  heightMm: 2600,
};

export type CabinetDepthMm = 600 | 700;

/** An occupied wall-only column at 980..1000 on wall B of a left corner at depth 700. It stands over the base return
 *  (which ends at 1000) and past the wall row's corner piece (which ends at 970), so the assembly's far edge is read
 *  right only if no wall-row piece decides it: a partner search that does not skip it takes it as the partner. */
export const SLIVER_OVER_THE_BASE_RETURN_AT_700: DesignPlacement = {
  id: "sliver",
  wall: "B",
  alongMm: 990,
  y0Mm: 1500,
  body: { buildId: "open-shelf-600", widthMm: 20, heightMm: 700 },
};

export function withPlacementsAdded(
  world: MoveWorld,
  added: readonly DesignPlacement[],
): MoveWorld {
  return loadedWorld(
    { ...world.design, placements: [...world.design.placements, ...added] },
    world.catalog,
  );
}

export type StoredGap = NonNullable<Design["emptyColumns"]>[number];

export interface CraftedWorldInput {
  readonly room: DesignRoom;
  readonly depthMm?: CabinetDepthMm;
  readonly columns: readonly FixtureColumn[];
  readonly extra?: readonly DesignPlacement[];
  /** The stored empty columns the generator wrote that stay, such as a U's upper-row gaps over a corner leg.
   *  None by default. */
  readonly keepGaps?: (gap: StoredGap) => boolean;
}

const generatedBases = new Map<string, MoveWorld>();

function generatedBase(room: DesignRoom, depthMm: CabinetDepthMm): MoveWorld {
  const key = `${JSON.stringify(room)}@${String(depthMm)}`;
  const known = generatedBases.get(key);
  if (known) return known;
  const base = generatedWorld(room, depthMm);
  generatedBases.set(key, base);
  return base;
}

export function craftedWorld(input: CraftedWorldInput): MoveWorld {
  const depthMm = input.depthMm ?? 600;
  const base = generatedBase(input.room, depthMm);
  const cornerIds = new Set(
    base.records.filter((record) => record.corner).map(({ id }) => id),
  );
  const keptGaps = (base.design.emptyColumns ?? []).filter(
    input.keepGaps ?? (() => false),
  );
  const design: Design = withFrozenMap(
    {
      ...base.design,
      placements: [
        ...base.design.placements.filter(({ id }) => cornerIds.has(id)),
        ...input.columns.flatMap(placementsOf),
        ...(input.extra ?? []),
      ],
    },
    { emptyColumns: keptGaps, columnExtents: [] },
  );
  return loadedWorld(design);
}

/** A column standing `leftMm` from its wall's corner end, `widthMm` wide: an odd width is centred on the next
 *  whole millimetre, so it stands half a millimetre to the right of `leftMm`. */
export function columnFrom(
  id: string,
  wall: DesignWall,
  leftMm: number,
  widthMm: number,
  levels: Partial<Record<Level, string | undefined>> = {},
): FixtureColumn {
  return {
    id,
    wall,
    alongMm: Math.round(leftMm + widthMm / 2),
    widthMm,
    levels,
  };
}

/** A column mounted on the wall A side of a right-hand corner: its right edge stands `rightMm` from wall A's left end. */
export function columnEndingAt(
  id: string,
  wall: DesignWall,
  rightMm: number,
  widthMm: number,
  levels: Partial<Record<Level, string | undefined>> = {},
): FixtureColumn {
  return columnFrom(id, wall, rightMm - widthMm, widthMm, levels);
}

export function moveInCrafted(
  world: MoveWorld,
  placementId: string,
  towards: MoveSide,
) {
  return moveColumn({
    design: world.design,
    catalog: world.catalog,
    columns: world.recordedColumns,
    target: { kind: "placement", id: placementId },
    towards,
    occurredAt: MOVE_OCCURRED_AT,
  });
}

/** The ids of the corner pieces a world holds: what a move never moves and never offers a move. */
export function structuralPlacementIds(world: MoveWorld): readonly string[] {
  return world.records.filter((record) => record.corner).map(({ id }) => id);
}
