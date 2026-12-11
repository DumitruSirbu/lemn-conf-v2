// The properties every accepted move owes (M15 AC-M1 to AC-M9, AC-M15), stated once so the generated-room
// sweep and the random command sequences hold the same claims. Expectations are worked from the document by
// `move-oracle.ts`; a tally of the arms a sweep reached lets a test demand a floor per arm.
import { expect } from "vitest";

import { EXTRACTOR_HOOD_KIND } from "../../src/catalog.js";
import type {
  ColumnsMovedEffect,
  CommandSuccess,
} from "../../src/commands/command-result.js";
import { moveColumn } from "../../src/commands/move-column.js";
import type { MoveSide } from "../../src/commands/rejection.js";
import { mergeAdjacentEmptyColumns } from "../../src/merge-empty-columns.js";
import { alongWallM } from "../../src/commands/along-wall.js";
import {
  cabinetDepthMmOf,
  type Design,
  type DesignWall,
} from "../../src/design.js";
import { MILLIMETRES_PER_METRE } from "../../src/millimetres.js";
import { validateDesignForCatalog } from "../../src/validate-design.js";
import {
  withCurrentFullHeightMembers,
  type Column,
  type PlacementRecord,
} from "../../src/void-engine.js";
import { classifyMove, widthOf, type OracleSpan } from "./move-oracle.js";
import { advancedBy, MOVE_OCCURRED_AT, type MoveWorld } from "./move-world.js";

export class Tally {
  private readonly counts = new Map<string, number>();

  hit(arm: string): void {
    this.counts.set(arm, (this.counts.get(arm) ?? 0) + 1);
  }

  count(arm: string): number {
    return this.counts.get(arm) ?? 0;
  }

  report(): string {
    return JSON.stringify(Object.fromEntries(this.counts));
  }
}

const OPPOSITE: Readonly<Record<MoveSide, MoveSide>> = {
  lower: "higher",
  higher: "lower",
};

export function moveOf(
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

/** The wall a placement of `design` stands on. */
export function wallOf(
  design: Design,
  placementId: string,
): DesignWall | undefined {
  return design.placements.find((placement) => placement.id === placementId)
    ?.wall;
}

/** Whether an accepted move stood any placement it moved on another wall: a jump over a corner. */
export function movedAcrossACorner(
  before: Design,
  success: CommandSuccess<ColumnsMovedEffect>,
): boolean {
  return success.effect.movedPlacementIds.some(
    (id) => wallOf(success.design, id) !== wallOf(before, id),
  );
}

/** Every claim an accepted move makes. `before` is the world the move was asked of. A jump over a corner is held
 *  to what holds of any move; what it leaves behind, column by column, is `move-across-corner.*.test.ts`'s. */
export function expectAcceptedMoveSound(
  before: MoveWorld,
  record: PlacementRecord,
  towards: MoveSide,
  success: CommandSuccess<ColumnsMovedEffect>,
  tally: Tally,
): void {
  const label = `${record.id} ${towards}`;
  const after = advancedBy(before, success);
  const verdict = classifyMove(before, record, towards);
  expect(
    ["occupied", "empty", "jump"],
    `${label} was classed ${verdict.kind}`,
  ).toContain(verdict.kind);
  expectSoundWhateverTheMove(before, after, success, label);
  if (verdict.kind === "jump") {
    tally.hit("jump");
    return;
  }
  const { selected, neighbour } = verdict;
  if (!neighbour) throw new Error(`${label} has no neighbour to check against`);

  expectOnlyTheTwoColumnsTranslated(before, success, towards, verdict, label);
  expectFrozenFactsTravelled(before, after, selected.ids, label);
  expectNeighbourFactsTravelled(
    { before, after, selected, neighbour, towards, wall: record.wall },
    tally,
    label,
  );
  tally.hit(`wall-${record.wall}@${String(cabinetDepthMmOf(before.design))}`);
  tally.hit(
    neighbour.ids.length === 0 ? "gap-neighbour" : "occupied-neighbour",
  );
  if (neighbour.ids.length > 0) {
    tally.hit(
      widthOf(selected) === widthOf(neighbour)
        ? "equal-widths"
        : "unequal-widths",
    );
  }
  if (record.kind === EXTRACTOR_HOOD_KIND || hasAHood(before, selected.ids)) {
    tally.hit("hood-travelled");
  }
  const mergeFired = success.effect.columns.size < before.recordedColumns.size;
  tally.hit(mergeFired ? "merge-fired" : "no-merge");
  if (!mergeFired)
    expectMoveBackIsAnInverse(before, after, record, towards, label, tally);
}

/** What no move may break, a swap or a jump: nothing newly under an opening or overlapped, the corner pieces
 *  untouched, no new validation issue, and the published map merged and its flags fresh. */
function expectSoundWhateverTheMove(
  before: MoveWorld,
  after: MoveWorld,
  success: CommandSuccess<ColumnsMovedEffect>,
  label: string,
): void {
  expectNoBodyNewlyUnderAnOpening(before, after, label);
  expectNoFrameNewlyOverlapped(before, after, label);
  expectCornerBodiesUntouched(before, after, label);
  expectNoNewValidationIssue(before, after, label);
  expectMergedOrFresh(success, after, label);
}

function expectMergedOrFresh(
  success: CommandSuccess<ColumnsMovedEffect>,
  after: MoveWorld,
  label: string,
): void {
  const effectColumns = success.effect.columns;
  expect(mergeAdjacentEmptyColumns(effectColumns, after.records), label).toBe(
    effectColumns,
  );
  expect(
    effectColumns,
    `${label}: the published flags are not a fresh derivation`,
  ).toEqual(withCurrentFullHeightMembers(effectColumns, after.records));
}

function hasAHood(world: MoveWorld, ids: readonly string[]): boolean {
  return world.records.some(
    (record) => ids.includes(record.id) && record.kind === EXTRACTOR_HOOD_KIND,
  );
}

/** AC-M1 and AC-M2 together: each placement's `alongMm` moved by exactly what the rule says (+W of the higher
 *  column for the lower one, minus W of the lower for the higher, zero for everyone else), and nothing else
 *  about any placement changed. W is the oracle's, read from the stored millimetres. */
function expectOnlyTheTwoColumnsTranslated(
  before: MoveWorld,
  success: CommandSuccess<ColumnsMovedEffect>,
  towards: MoveSide,
  verdict: ReturnType<typeof classifyMove>,
  label: string,
): void {
  const { selected, neighbour } = verdict;
  if (!neighbour) return;
  const [lower, higher] =
    towards === "higher" ? [selected, neighbour] : [neighbour, selected];
  const expectedDelta = new Map<string, number>([
    ...lower.ids.map((id) => [id, widthOf(higher)] as const),
    ...higher.ids.map((id) => [id, -widthOf(lower)] as const),
  ]);
  expect(
    success.design.placements.map(({ id }) => id),
    label,
  ).toEqual(before.design.placements.map(({ id }) => id));
  for (const [index, placement] of success.design.placements.entries()) {
    const was = before.design.placements[index];
    if (!was) throw new Error(`${label}: placement ${placement.id} is new`);
    expect(placement.alongMm - was.alongMm, `${label}: ${placement.id}`).toBe(
      expectedDelta.get(placement.id) ?? 0,
    );
    expect({ ...placement, alongMm: 0 }, `${label}: ${placement.id}`).toEqual({
      ...was,
      alongMm: 0,
    });
    expect(
      Number.isInteger(placement.alongMm),
      `${label}: ${placement.id}`,
    ).toBe(true);
  }
}

interface NeighbourMove {
  readonly before: MoveWorld;
  readonly after: MoveWorld;
  readonly selected: OracleSpan;
  readonly neighbour: OracleSpan;
  readonly towards: MoveSide;
  readonly wall: DesignWall;
}

/** AC-M3 for the other column of the pair: an occupied neighbour is read by its members, a gap by its frozen
 *  entry at the centre the swap carries it to. A gap the re-merge folded into the gap beside it has no entry of
 *  its own afterwards, which the tally records, so the check cannot pass by never looking. */
function expectNeighbourFactsTravelled(
  move: NeighbourMove,
  tally: Tally,
  label: string,
): void {
  const { before, after, selected, neighbour } = move;
  if (neighbour.ids.length > 0) {
    expectFrozenFactsTravelled(before, after, neighbour.ids, label);
    return;
  }
  const deltaMm =
    move.towards === "higher" ? -widthOf(selected) : widthOf(selected);
  const centreMm = (neighbour.leftMm + neighbour.rightMm) / 2;
  const wasFrozen = frozenGapAt(before, move.wall, centreMm);
  const isFrozen = frozenGapAt(after, move.wall, centreMm + deltaMm);
  expect(wasFrozen, `${label}: the gap has no frozen entry`).toBeDefined();
  if (!isFrozen) {
    tally.hit("gap-facts-merged");
    return;
  }
  expect(frozenFactsOf(isFrozen), label).toEqual(frozenFactsOf(wasFrozen));
  tally.hit("gap-facts-checked");
}

function frozenGapAt(
  world: MoveWorld,
  wall: DesignWall,
  centreMm: number,
): Column | undefined {
  const occupied = new Set(world.records.map((record) => record.col));
  return [...world.recordedColumns.values()].find(
    (column) =>
      column.wall === wall &&
      !occupied.has(column.key) &&
      Math.abs(alongWallM(wall, column) * MILLIMETRES_PER_METRE - centreMm) <
        0.5,
  );
}

function frozenFactsOf(column: Column | undefined) {
  return {
    regions: column?.regions,
    top: column?.top,
    d: column?.d,
    ry: column?.ry,
  };
}

/** AC-M3: the moved occupied column's frozen `regions`, `top`, `d` and `ry` stand under its new key. */
function expectFrozenFactsTravelled(
  before: MoveWorld,
  after: MoveWorld,
  ids: readonly string[],
  label: string,
): void {
  const anyId = ids[0];
  if (anyId === undefined) return;
  const keyBefore = before.records.find((record) => record.id === anyId)?.col;
  const keyAfter = after.records.find((record) => record.id === anyId)?.col;
  const wasFrozen =
    keyBefore === undefined ? undefined : before.recordedColumns.get(keyBefore);
  const isFrozen =
    keyAfter === undefined ? undefined : after.recordedColumns.get(keyAfter);
  expect(wasFrozen, label).toBeDefined();
  expect(isFrozen, label).toBeDefined();
  expect(frozenFactsOf(isFrozen), label).toEqual(frozenFactsOf(wasFrozen));
}

/** AC-M8: no body stands under an opening that did not already stand over it. A hood is allowed to overhang
 *  an opening it overhung or was carried over by design, so hoods are left out. */
function expectNoBodyNewlyUnderAnOpening(
  before: MoveWorld,
  after: MoveWorld,
  label: string,
): void {
  const covered = (world: MoveWorld) =>
    new Set(
      world.records
        .filter((record) => record.kind !== EXTRACTOR_HOOD_KIND)
        .filter((record) =>
          world.voids.some(
            (opening) =>
              opening.wall === record.wall &&
              boxesOverlap(record.wall, record.frame, opening),
          ),
        )
        .map((record) => record.id),
    );
  const wasCovered = covered(before);
  for (const id of covered(after)) {
    expect(wasCovered.has(id), `${label}: ${id} newly under an opening`).toBe(
      true,
    );
  }
}

/** AC-M15: no pair of frames overlaps that did not overlap before, the hood included. */
function expectNoFrameNewlyOverlapped(
  before: MoveWorld,
  after: MoveWorld,
  label: string,
): void {
  const wasOverlapping = overlappingPairs(before);
  for (const pair of overlappingPairs(after)) {
    expect(wasOverlapping.has(pair), `${label}: ${pair} newly overlaps`).toBe(
      true,
    );
  }
}

function overlappingPairs(world: MoveWorld): ReadonlySet<string> {
  const pairs = new Set<string>();
  for (const [index, left] of world.records.entries()) {
    for (const right of world.records.slice(index + 1)) {
      if (
        left.wall === right.wall &&
        boxesOverlap(left.wall, left.frame, right.frame)
      ) {
        pairs.add([left.id, right.id].sort().join("|"));
      }
    }
  }
  return pairs;
}

interface Box {
  readonly x: number;
  readonly z: number;
  readonly w: number;
  readonly y0: number;
  readonly h: number;
}

/** Whether two boxes on one wall overlap along it and in height by more than float noise. */
function boxesOverlap(wall: string, left: Box, right: Box): boolean {
  const alongOf = (box: Box) => (wall === "A" ? box.x : box.z);
  const along =
    Math.min(alongOf(left) + left.w / 2, alongOf(right) + right.w / 2) -
    Math.max(alongOf(left) - left.w / 2, alongOf(right) - right.w / 2);
  const height =
    Math.min(left.y0 + left.h, right.y0 + right.h) -
    Math.max(left.y0, right.y0);
  return along > 1e-6 && height > 1e-6;
}

/** The saved document must be one the validator accepts as it accepted the one before: a move that left a stored
 *  empty column under a body, or two columns on one key, would be refused at save. */
function expectNoNewValidationIssue(
  before: MoveWorld,
  after: MoveWorld,
  label: string,
): void {
  const known = new Set(
    validateDesignForCatalog(before.design, before.catalog).map((issue) =>
      JSON.stringify(issue),
    ),
  );
  const added = validateDesignForCatalog(after.design, after.catalog).filter(
    (issue) => !known.has(JSON.stringify(issue)),
  );
  expect(added, `${label}: the moved design fails validation`).toEqual([]);
}

/** AC-M5: an accepted move changes no corner placement in any field. */
function expectCornerBodiesUntouched(
  before: MoveWorld,
  after: MoveWorld,
  label: string,
): void {
  for (const record of before.records.filter((candidate) => candidate.corner)) {
    expect(
      after.design.placements.find(({ id }) => id === record.id),
      `${label}: ${record.id}`,
    ).toEqual(before.design.placements.find(({ id }) => id === record.id));
  }
}

/** AC-M9: where no merge fired, the opposite move restores the placements and the frozen map exactly. */
function expectMoveBackIsAnInverse(
  before: MoveWorld,
  after: MoveWorld,
  record: PlacementRecord,
  towards: MoveSide,
  label: string,
  tally: Tally,
): void {
  const back = moveOf(after, record.id, OPPOSITE[towards]);
  expect(back.ok, `${label}: moving back was refused`).toBe(true);
  if (!back.ok) return;
  const restored = advancedBy(after, back);
  expect(restored.design.placements, label).toEqual(before.design.placements);
  expect(restored.recordedColumns, label).toEqual(before.recordedColumns);
  tally.hit("moved-back");
}
