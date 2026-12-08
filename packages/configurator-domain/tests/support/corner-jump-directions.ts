// One equal-width pair at every corner from every wall (A to B, B to A, and the U's right corner A to C, C to A), at
// both cabinet depths, each with the column past the corner an occupied one or an empty space and each, optionally,
// carrying a hood over its hob: the rooms in which a jump is offered, built so that nothing but the corner decides it.
import type { DesignRoom, DesignWall } from "../../src/design.js";
import type { MoveSide } from "../../src/commands/rejection.js";
import { sideTowardCorner, type OracleCorner } from "./corner-jump-oracle.js";
import {
  columnEndingAt,
  columnFrom,
  craftedWorld,
  CRAFTED_L_ROOM,
  CRAFTED_U_ROOM,
  type CabinetDepthMm,
} from "./corner-jump-worlds.js";
import { clearing, hoodPlacement, memberIdsOf } from "./move-fixtures.js";
import type { MoveWorld } from "./move-world.js";

/** The width every column of a direction has: the selected and its partner. */
export const PAIR_WIDTH_MM = 600;

/** The assembly's far edge on a wall of a left or right corner (ADR 0195 decision 4; the table
 *  `scripts/m15-census/reach-table.mjs` measures). */
export function farEdgeOf(wall: DesignWall, depthMm: CabinetDepthMm): number {
  return wall !== "A" && depthMm === 700 ? 1000 : 900;
}

export interface Direction {
  readonly label: string;
  readonly room: DesignRoom;
  readonly corner: OracleCorner;
  readonly fromWall: DesignWall;
}

export const DIRECTIONS: readonly Direction[] = [
  {
    label: "an L, from wall A",
    room: CRAFTED_L_ROOM,
    corner: "left",
    fromWall: "A",
  },
  {
    label: "an L, from wall B",
    room: CRAFTED_L_ROOM,
    corner: "left",
    fromWall: "B",
  },
  {
    label: "a U's left corner, from wall A",
    room: CRAFTED_U_ROOM,
    corner: "left",
    fromWall: "A",
  },
  {
    label: "a U's left corner, from wall B",
    room: CRAFTED_U_ROOM,
    corner: "left",
    fromWall: "B",
  },
  {
    label: "a U's right corner, from wall A",
    room: CRAFTED_U_ROOM,
    corner: "right",
    fromWall: "A",
  },
  {
    label: "a U's right corner, from wall C",
    room: CRAFTED_U_ROOM,
    corner: "right",
    fromWall: "C",
  },
];

export interface DirectionOptions {
  readonly depthMm: CabinetDepthMm;
  readonly isPartnerEmpty?: boolean;
  /** A hood of this width over the selected column's hob. */
  readonly hoodWidthMm?: number;
  readonly widthMm?: number;
}

export interface DirectionWorld {
  readonly world: MoveWorld;
  readonly selectedId: string;
  readonly towards: MoveSide;
}

/** The selected column `S` beside the corner on `fromWall` and the partner `P` first past it on the other wall,
 *  both `widthMm` wide, each on the span the corner's assembly leaves. */
export function directionWorld(
  direction: Direction,
  options: DirectionOptions,
): DirectionWorld {
  const { room, corner, fromWall } = direction;
  const widthMm = options.widthMm ?? PAIR_WIDTH_MM;
  const partnerWall = fromWall === "A" ? (corner === "left" ? "B" : "C") : "A";
  const selected = columnBesideTheCorner(
    "S",
    fromWall,
    corner,
    options.depthMm,
    widthMm,
    room,
  );
  const partner = columnBesideTheCorner(
    "P",
    partnerWall,
    corner,
    options.depthMm,
    widthMm,
    room,
  );
  const hob =
    options.hoodWidthMm === undefined
      ? []
      : [hoodOver(selected.alongMm, fromWall, options.hoodWidthMm)];
  const world = craftedWorld({
    room,
    depthMm: options.depthMm,
    columns: [selected, partner],
    extra: hob,
  });
  return {
    world: options.isPartnerEmpty
      ? clearing(world, memberIdsOf(partner))
      : world,
    selectedId: "S-base",
    towards: sideTowardCorner(fromWall, corner),
  };
}

function columnBesideTheCorner(
  id: string,
  wall: DesignWall,
  corner: OracleCorner,
  depthMm: CabinetDepthMm,
  widthMm: number,
  room: DesignRoom,
) {
  const isAtTheHigherEnd = wall === "A" && corner === "right";
  return isAtTheHigherEnd
    ? columnEndingAt(id, wall, room.widthMm - 900, widthMm)
    : columnFrom(id, wall, farEdgeOf(wall, depthMm), widthMm);
}

function hoodOver(alongMm: number, wall: DesignWall, widthMm: number) {
  return hoodPlacement("S-hood", alongMm, widthMm, wall);
}

/** Every direction at both depths, with the partner occupied and then empty. */
export function everyDirectionWorld(): readonly (DirectionWorld & {
  readonly label: string;
})[] {
  const depths: readonly CabinetDepthMm[] = [600, 700];
  return DIRECTIONS.flatMap((direction) =>
    depths.flatMap((depthMm) =>
      [false, true].map((isPartnerEmpty) => ({
        label: `${direction.label}, at ${String(depthMm)}${isPartnerEmpty ? ", partner empty" : ""}`,
        ...directionWorld(direction, { depthMm, isPartnerEmpty }),
      })),
    ),
  );
}
