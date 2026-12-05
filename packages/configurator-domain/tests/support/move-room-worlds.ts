// Whole rooms of hand-built columns on any wall (A, B, C) of any room shape, with the helpers a move test needs to
// judge the result: the saved document reloaded through the load seam, and openings standing over bodies. Columns
// come from `move-fixtures.ts`; this file adds the room, the document envelope and the checks.
import { expect } from "vitest";

import { moveColumn } from "../../src/commands/move-column.js";
import type { MoveSide } from "../../src/commands/rejection.js";
import type {
  Design,
  DesignPlacement,
  DesignRoom,
  DesignWall,
} from "../../src/design.js";
import {
  CURRENT_SCHEMA_VERSION,
  migrateDesign,
} from "../../src/migrate-design.js";
import { placementsOf, type FixtureColumn } from "./move-fixtures.js";
import { loadedWorld, MOVE_OCCURRED_AT, type MoveWorld } from "./move-world.js";

export const L_ROOM: DesignRoom = {
  shape: "L",
  widthMm: 3600,
  depthMm: 2400,
  heightMm: 2600,
};

export const U_ROOM: DesignRoom = {
  shape: "U",
  widthMm: 3600,
  depthMm: 2600,
  wallCMm: 2800,
  heightMm: 2600,
};

export function designOf(
  room: DesignRoom,
  placements: readonly DesignPlacement[],
): Design {
  return {
    room,
    presetId: null,
    settings: { cabinetDepthMm: 600 },
    placements: [...placements],
    createdAt: "2026-12-01T00:00:00.000Z",
    updatedAt: "2026-12-01T00:00:00.000Z",
  };
}

export function worldOf(
  room: DesignRoom,
  columns: readonly FixtureColumn[],
  extra: readonly DesignPlacement[] = [],
): MoveWorld {
  return loadedWorld(
    designOf(room, [...columns.flatMap(placementsOf), ...extra]),
  );
}

export function moveInWorld(
  world: MoveWorld,
  placementId: string,
  towards: MoveSide,
  overrides: Partial<Parameters<typeof moveColumn>[0]> = {},
) {
  return moveColumn({
    design: world.design,
    catalog: world.catalog,
    columns: world.recordedColumns,
    target: { kind: "placement", id: placementId },
    towards,
    occurredAt: MOVE_OCCURRED_AT,
    ...overrides,
  });
}

export function alongMmOf(design: Design, placementId: string): number {
  const placement = design.placements.find(({ id }) => id === placementId);
  if (!placement) throw new Error(`no placement ${placementId}`);
  return placement.alongMm;
}

interface Box {
  readonly x: number;
  readonly z: number;
  readonly w: number;
  readonly y0: number;
  readonly h: number;
}

/** Every pair of (opening, body frame) on one wall that overlap along it and in height by more than float noise. */
export function openingsOverBodies(world: MoveWorld): string[] {
  const alongOf = (wall: DesignWall, box: Box) =>
    wall === "A" ? box.x : box.z;
  return world.voids.flatMap((opening) =>
    world.records
      .filter((record) => record.wall === opening.wall)
      .filter((record) => {
        const along =
          Math.min(
            alongOf(record.wall, record.frame) + record.frame.w / 2,
            alongOf(opening.wall, opening) + opening.w / 2,
          ) -
          Math.max(
            alongOf(record.wall, record.frame) - record.frame.w / 2,
            alongOf(opening.wall, opening) - opening.w / 2,
          );
        const height =
          Math.min(record.frame.y0 + record.frame.h, opening.y0 + opening.h) -
          Math.max(record.frame.y0, opening.y0);
        return along > 1e-6 && height > 1e-6;
      })
      .map((record) => `${opening.id} over ${record.id}`),
  );
}

/** Openings are a set: the order they are listed in follows the map's insertion order, which a reload rebuilds. */
export function byId<T extends { readonly id: string }>(
  items: readonly T[],
): T[] {
  return [...items].sort((left, right) => left.id.localeCompare(right.id));
}

/** The world the load seam rebuilds from the saved document alone: JSON out, `migrateDesign` in, then derived. */
export function reloadedWorld(world: MoveWorld): MoveWorld {
  const raw: unknown = JSON.parse(JSON.stringify(world.design));
  const design = migrateDesign(CURRENT_SCHEMA_VERSION, raw, world.catalog);
  return loadedWorld(design, world.catalog);
}

/** Records, voids and both column faces equal what the store holds, so nothing lives only in memory. */
export function expectReloadEqualsHeld(held: MoveWorld, label: string): void {
  const loaded = reloadedWorld(held);
  expect(loaded.design, `${label}: design`).toEqual(held.design);
  expect(loaded.records, `${label}: records`).toEqual(held.records);
  expect(byId(loaded.voids), `${label}: voids`).toEqual(byId(held.voids));
  expect(loaded.recordedColumns, `${label}: recorded columns`).toEqual(
    held.recordedColumns,
  );
  expect(loaded.columns, `${label}: published columns`).toEqual(held.columns);
}
