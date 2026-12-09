// Hand-built runs on wall A for the move tests: a column is the stack of bodies filed under one key, built from
// a spec so a witness reads as the geometry it names. Every body takes the seeded base, wall or top geometry;
// a spec may override one member's centre or width, which is how a crafted offset-member column is made.
import type { Design, DesignPlacement, DesignWall } from "../../src/design.js";
import { removePlacement } from "../../src/commands/remove-placement.js";
import { syntheticDesign } from "./synthetic-world.js";
import {
  advancedBy,
  loadedWorld,
  MOVE_OCCURRED_AT,
  type MoveWorld,
} from "./move-world.js";

export type Level = "base" | "wall" | "top";

const LEVEL_GEOMETRY: Readonly<
  Record<Level, { readonly y0Mm: number; readonly heightMm: number }>
> = {
  base: { y0Mm: 0, heightMm: 820 },
  wall: { y0Mm: 1500, heightMm: 700 },
  top: { y0Mm: 2200, heightMm: 400 },
};

/** Entries whose §7 equivalents are `widthFlex: 'fit'` on the standard set, so a column of them takes any
 *  width a fixture names. */
const DEFAULT_LEVELS: Readonly<Record<Level, string | undefined>> = {
  base: "base-drawer2-600",
  wall: "open-shelf-600",
  top: undefined,
};

interface MemberOverride {
  readonly alongMm?: number;
  readonly widthMm?: number;
}

export interface FixtureColumn {
  readonly id: string;
  /** The wall the column stands on; wall A when left out. */
  readonly wall?: DesignWall;
  readonly alongMm: number;
  readonly widthMm: number;
  /** A level named here with `undefined` is left out of the column. */
  readonly levels?: Partial<Record<Level, string | undefined>>;
  readonly overrides?: Partial<Record<Level, MemberOverride>>;
}

export function memberIdsOf(column: FixtureColumn): readonly string[] {
  return levelsOf(column).map(([level]) => `${column.id}-${level}`);
}

export function placementsOf(column: FixtureColumn): DesignPlacement[] {
  return levelsOf(column).map(([level, buildId]) => ({
    id: `${column.id}-${level}`,
    wall: column.wall ?? "A",
    alongMm: column.overrides?.[level]?.alongMm ?? column.alongMm,
    y0Mm: LEVEL_GEOMETRY[level].y0Mm,
    body: {
      buildId,
      widthMm: column.overrides?.[level]?.widthMm ?? column.widthMm,
      heightMm: LEVEL_GEOMETRY[level].heightMm,
    },
  }));
}

/** A hood over `alongMm`, at the wall row, in whatever width it keeps. */
export function hoodPlacement(
  id: string,
  alongMm: number,
  widthMm: number,
  wall: DesignWall = "A",
): DesignPlacement {
  return {
    id,
    wall,
    alongMm,
    y0Mm: LEVEL_GEOMETRY.wall.y0Mm,
    body: { buildId: "hood", widthMm, heightMm: 700 },
  };
}

export function fixtureWorld(
  columns: readonly FixtureColumn[],
  extra: readonly DesignPlacement[] = [],
): MoveWorld {
  return loadedWorld(
    syntheticDesign([...columns.flatMap(placementsOf), ...extra]),
  );
}

/** Each body removed through the real command and reconciled as the store does, which is the only way a
 *  column becomes a gap that keeps its extent. */
export function clearing(
  world: MoveWorld,
  placementIds: readonly string[],
): MoveWorld {
  return placementIds.reduce((current, id) => {
    const result = removePlacement({
      design: current.design,
      catalog: current.catalog,
      target: { kind: "placement", id },
      occurredAt: MOVE_OCCURRED_AT,
    });
    if (!result.ok) {
      throw new Error(`fixture could not remove ${id}: ${result.reason.code}`);
    }
    return advancedBy(current, result);
  }, world);
}

function levelsOf(
  column: FixtureColumn,
): readonly (readonly [Level, string])[] {
  const levels = { ...DEFAULT_LEVELS, ...column.levels };
  return (Object.keys(LEVEL_GEOMETRY) as Level[]).flatMap((level) => {
    const buildId = levels[level];
    return buildId === undefined ? [] : [[level, buildId] as const];
  });
}

/** W1 | V1 | H | V2 | G: H is a 600 mm base under an 800 mm hood. V1 and V2 are bases with nothing above, so the
 *  hood's 100 mm overhang each side stands over no frame. G is an empty column, which a hood carried beside it
 *  overhangs. */
export function hoodBesideBareBases(): MoveWorld {
  return hoodRun({ withAGapBeyond: true });
}

/** The same run without G: carried higher, the hood stands over bare bases and nothing else. */
export function hoodBetweenBareBases(): MoveWorld {
  return hoodRun({ withAGapBeyond: false });
}

function hoodRun(options: { readonly withAGapBeyond: boolean }): MoveWorld {
  const gap: FixtureColumn = { id: "G", alongMm: 3150, widthMm: 700 };
  const columns: FixtureColumn[] = [
    { id: "W1", alongMm: 300, widthMm: 600 },
    { id: "V1", alongMm: 1000, widthMm: 800, levels: { wall: undefined } },
    { id: "H", alongMm: 1700, widthMm: 600, levels: { wall: undefined } },
    { id: "V2", alongMm: 2400, widthMm: 800, levels: { wall: undefined } },
  ];
  const world = fixtureWorld(
    options.withAGapBeyond ? [...columns, gap] : columns,
    [hoodPlacement("H-hood", 1700, 800)],
  );
  return options.withAGapBeyond ? clearing(world, memberIdsOf(gap)) : world;
}

/** `id:wall` of every placement, in document order: what a move that keeps every body on its wall leaves as it was. */
export function wallsOf(design: Design): string[] {
  return design.placements.map(({ id, wall }) => `${id}:${wall}`);
}

/** Where a placement stands along its wall, edge to edge. */
export function spanOfPlacement(
  design: Design,
  id: string,
): { readonly leftMm: number; readonly rightMm: number } {
  const placement = design.placements.find((candidate) => candidate.id === id);
  if (!placement) throw new Error(`no placement ${id}`);
  return {
    leftMm: placement.alongMm - placement.body.widthMm / 2,
    rightMm: placement.alongMm + placement.body.widthMm / 2,
  };
}
