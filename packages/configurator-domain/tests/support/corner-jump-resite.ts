// What a written jump must leave behind (ADR 0195 decisions 7 and 8), stated from the document and the
// specification's own arithmetic, never by calling the command: `referenceJump` re-sites the two columns exactly as
// decision 7 says, and every `expect…` below holds a result to it. A result from `moveColumn` and a result from
// `referenceJump` therefore meet in the same checks, and a check that accepts a correct result is shown to refuse
// each wrong one (`move-across-corner.checkers.test.ts`), so a test that uses them cannot be one that never fails.
import { expect } from "vitest";

import type {
  ColumnsMovedEffect,
  CommandSuccess,
} from "../../src/commands/command-result.js";
import { succeedWith } from "../../src/commands/command-result.js";
import type { Design, DesignPlacement } from "../../src/design.js";
import { mergeAdjacentEmptyColumns } from "../../src/merge-empty-columns.js";
import { InvalidDesignError } from "../../src/repository.js";
import { priceDesign } from "../../src/pricing/price-design.js";
import { SAMPLE_PRICE_BOOK } from "../../src/pricing/sample-price-book.js";
import { deriveColumnKeyAt } from "../../src/module-grid.js";
import { deriveCabinetWorldTransform } from "../../src/room-transforms.js";
import {
  derivePlacementRecords,
  withCurrentFullHeightMembers,
  type Column,
  type PlacementRecord,
} from "../../src/void-engine.js";
import {
  columnsOn,
  type JumpPair,
  type OracleColumn,
} from "./corner-jump-oracle.js";
import { NOTHING_DISABLED } from "./availability.js";
import { MEASURED_DEEPENING_ROWS } from "./deepening-rows.js";
import { overlappingFramePairs } from "./frame-overlap-pairs.js";
import { byId, reloadedWorld } from "./move-room-worlds.js";
import { advancedBy, type MoveWorld } from "./move-world.js";

const MILLIMETRES_PER_METRE = 1000;
const FLOAT_NOISE_M = 1e-6;

// ---------------------------------------------------------------------------------------------------------------
// The jump, by the specification's arithmetic.

/** Decision 7 for a pair that passed every refusal: each member of the selected column takes the partner's wall and
 *  `alongMm + D`, each member of the partner the selected column's wall and `alongMm - D`, and each frozen entry
 *  moves under its new key with its wall, yaw and off-wall coordinate re-derived through the receiving wall. */
export function referenceJump(
  before: MoveWorld,
  pair: JumpPair,
  occurredAt = "2026-12-08T10:00:00.000Z",
): CommandSuccess<ColumnsMovedEffect> {
  const { selected, partner, deltaMm } = pair;
  const moved = new Map<string, DesignPlacement>();
  for (const placement of before.design.placements) {
    if (selected.ids.includes(placement.id)) {
      moved.set(placement.id, {
        ...placement,
        wall: partner.wall,
        alongMm: placement.alongMm + deltaMm,
      });
    } else if (partner.ids.includes(placement.id)) {
      moved.set(placement.id, {
        ...placement,
        wall: selected.wall,
        alongMm: placement.alongMm - deltaMm,
      });
    }
  }
  const design: Design = {
    ...before.design,
    placements: before.design.placements.map(
      (placement) => moved.get(placement.id) ?? placement,
    ),
    updatedAt: occurredAt,
  };
  return succeedWith(design, {
    type: "columns_moved",
    placementId: selected.ids[0] ?? "",
    towards: "lower",
    movedPlacementIds: [...moved.keys()],
    columns: referenceColumns(before, design, pair),
  });
}

function referenceColumns(
  before: MoveWorld,
  design: Design,
  pair: JumpPair,
): ReadonlyMap<string, Column> {
  const { selected, partner } = pair;
  const selectedEntry = frozenEntryOf(before, selected);
  const partnerEntry = frozenEntryOf(before, partner);
  const next = new Map(before.recordedColumns);
  next.delete(selectedEntry.key);
  next.delete(partnerEntry.key);
  const roomWidthM = before.design.room.widthMm / MILLIMETRES_PER_METRE;
  for (const entry of [
    reanchored(selectedEntry, partner, roomWidthM),
    reanchored(partnerEntry, selected, roomWidthM),
  ]) {
    next.set(entry.key, entry);
  }
  const after = derivePlacementRecords(design, before.catalog);
  return withCurrentFullHeightMembers(
    mergeAdjacentEmptyColumns(next, after),
    after,
  );
}

/** The frozen entry a column stands under: the key its members are filed under, or for a gap the entry on that
 *  wall whose centre is the gap's. */
export function frozenEntryOf(world: MoveWorld, column: OracleColumn): Column {
  const memberId = column.ids[0];
  const member = world.records.find((record) => record.id === memberId);
  const entry =
    member === undefined
      ? [...world.recordedColumns.values()].find(
          (candidate) =>
            candidate.wall === column.wall &&
            Math.abs(
              alongOf(candidate) * MILLIMETRES_PER_METRE -
                (column.leftMm + column.rightMm) / 2,
            ) < 0.5,
        )
      : world.recordedColumns.get(member.col);
  if (!entry) throw new Error(`no frozen entry for ${JSON.stringify(column)}`);
  return entry;
}

export function alongOf(entry: Column): number {
  return entry.wall === "A" ? entry.x : entry.z;
}

/** What `entry` looks like standing where `target` stands, on `target`'s wall. */
export function reanchored(
  entry: Column,
  target: OracleColumn,
  roomWidthM: number,
): Column {
  const centreM = (target.leftMm + target.rightMm) / 2 / MILLIMETRES_PER_METRE;
  const transform = deriveCabinetWorldTransform({
    wall: target.wall,
    alongM: centreM,
    y0M: 0,
    depthM: entry.d,
    roomWidthM,
  });
  return {
    ...entry,
    key: deriveColumnKeyAt(target.wall, centreM),
    wall: target.wall,
    ry: transform.yawRadians,
    x: transform.position.x,
    z: transform.position.z,
  };
}

// ---------------------------------------------------------------------------------------------------------------
// What a written jump owes.

/** Only `wall` and `alongMm` differ, by exactly `D` in each direction, and the two columns stand where the other
 *  stood, member by member (decision 7, plan AC-J4). */
export function expectOnlyWallAndAlongChanged(
  before: MoveWorld,
  result: CommandSuccess<ColumnsMovedEffect>,
  pair: JumpPair,
): void {
  const { selected, partner, deltaMm } = pair;
  expect(result.design.placements.map(({ id }) => id)).toEqual(
    before.design.placements.map(({ id }) => id),
  );
  for (const [index, was] of before.design.placements.entries()) {
    const now = result.design.placements[index];
    const expected = expectedPlacement(was, { selected, partner, deltaMm });
    expect(now, was.id).toEqual(expected);
    expect(
      Number.isInteger(now?.alongMm),
      `${was.id}: a whole millimetre`,
    ).toBe(true);
  }
  const after = advancedBy(before, result);
  const selectedNow = columnsOn(after, partner.wall).find((column) =>
    selected.ids.every((id) => column.ids.includes(id)),
  );
  expect(
    selectedNow,
    "the selected column stands on the partner's wall",
  ).toMatchObject({
    wall: partner.wall,
    leftMm: partner.leftMm,
    rightMm: partner.rightMm,
  });
  if (partner.ids.length === 0) return;
  const partnerNow = columnsOn(after, selected.wall).find((column) =>
    partner.ids.every((id) => column.ids.includes(id)),
  );
  expect(
    partnerNow,
    "the partner stands on the selected column's wall",
  ).toMatchObject({
    wall: selected.wall,
    leftMm: selected.leftMm,
    rightMm: selected.rightMm,
  });
}

function expectedPlacement(
  was: DesignPlacement,
  pair: Pick<JumpPair, "selected" | "partner" | "deltaMm">,
): DesignPlacement {
  if (pair.selected.ids.includes(was.id)) {
    return {
      ...was,
      wall: pair.partner.wall,
      alongMm: was.alongMm + pair.deltaMm,
    };
  }
  if (pair.partner.ids.includes(was.id)) {
    return {
      ...was,
      wall: pair.selected.wall,
      alongMm: was.alongMm - pair.deltaMm,
    };
  }
  return was;
}

/** Every structural placement, and every frozen entry of every assembly column, is as it was (plan AC-J5). */
export function expectCornerUntouched(
  before: MoveWorld,
  after: MoveWorld,
  assembly: readonly OracleColumn[],
): void {
  for (const record of before.records.filter((candidate) => candidate.corner)) {
    expect(
      after.design.placements.find(({ id }) => id === record.id),
      record.id,
    ).toEqual(before.design.placements.find(({ id }) => id === record.id));
  }
  for (const column of assembly) {
    const entryBefore = frozenEntryOf(before, column);
    expect(after.recordedColumns.get(entryBefore.key), entryBefore.key).toEqual(
      entryBefore,
    );
  }
}

/** Each moved frozen entry stands under the key of the span it moved to, with its wall, yaw and off-wall
 *  coordinate those of a body there, and its `regions`, `top`, `d` and `depthFromBuildId` as they were
 *  (AC-J6 and AC-J7). Where the partner is a gap the re-merge may fold it into a neighbour, which is reported. */
export function expectEntriesReanchored(
  before: MoveWorld,
  after: MoveWorld,
  pair: JumpPair,
): { readonly isMerged: boolean } {
  const roomWidthM = before.design.room.widthMm / MILLIMETRES_PER_METRE;
  let isMerged = false;
  for (const [moving, target] of [
    [pair.selected, pair.partner],
    [pair.partner, pair.selected],
  ] as const) {
    const entryBefore = frozenEntryOf(before, moving);
    const expected = reanchored(entryBefore, target, roomWidthM);
    const entryAfter = after.recordedColumns.get(expected.key);
    if (!entryAfter) {
      expect(moving.ids, "only a gap may be folded into its neighbour").toEqual(
        [],
      );
      isMerged = true;
      continue;
    }
    expect(entryAfter, expected.key).toMatchObject({
      key: expected.key,
      wall: expected.wall,
      ry: expected.ry,
      regions: entryBefore.regions,
      top: entryBefore.top,
      d: entryBefore.d,
      depthFromBuildId: entryBefore.depthFromBuildId,
    });
    const centreMm = alongOf(entryAfter) * MILLIMETRES_PER_METRE;
    expect(
      Math.abs(centreMm - Math.round(centreMm)),
      `${expected.key}: a whole millimetre`,
    ).toBeLessThan(1e-6);
    expect(entryAfter.x, `${expected.key} x`).toBeCloseTo(expected.x, 9);
    expect(entryAfter.z, `${expected.key} z`).toBeCloseTo(expected.z, 9);
  }
  return { isMerged };
}

/** Every other frozen entry is as it was, and the map is its own fixpoint under the re-merge (AC-J6). */
export function expectOtherEntriesUnchanged(
  before: MoveWorld,
  after: MoveWorld,
  pair: JumpPair,
): void {
  const moving = new Set(
    [pair.selected, pair.partner].map(
      (column) => frozenEntryOf(before, column).key,
    ),
  );
  for (const [key, entry] of before.recordedColumns) {
    if (moving.has(key)) continue;
    expect(after.recordedColumns.get(key), key).toEqual(entry);
  }
  expect(mergeAdjacentEmptyColumns(after.recordedColumns, after.records)).toBe(
    after.recordedColumns,
  );
}

// ---------------------------------------------------------------------------------------------------------------
// Nothing inside anything.

interface WorldBox {
  readonly id: string;
  readonly minX: number;
  readonly maxX: number;
  readonly minY: number;
  readonly maxY: number;
  readonly minZ: number;
  readonly maxZ: number;
}

/** A frame as the box it fills in the room. A yaw of a quarter turn (walls B and C) swaps the box's two plan
 *  extents, so its width runs along `z` and its depth along `x`. */
export function worldBoxOf(record: PlacementRecord): WorldBox {
  const { frame } = record;
  const isTurned = Math.abs(Math.sin(frame.ry)) > 0.5;
  const halfX = (isTurned ? frame.d : frame.w) / 2;
  const halfZ = (isTurned ? frame.w : frame.d) / 2;
  return {
    id: record.id,
    minX: frame.x - halfX,
    maxX: frame.x + halfX,
    minY: frame.y0,
    maxY: frame.y0 + frame.h,
    minZ: frame.z - halfZ,
    maxZ: frame.z + halfZ,
  };
}

function boxesIntersect(left: WorldBox, right: WorldBox): boolean {
  const gap = (lowA: number, highA: number, lowB: number, highB: number) =>
    Math.min(highA, highB) - Math.max(lowA, lowB);
  return (
    gap(left.minX, left.maxX, right.minX, right.maxX) > FLOAT_NOISE_M &&
    gap(left.minY, left.maxY, right.minY, right.maxY) > FLOAT_NOISE_M &&
    gap(left.minZ, left.maxZ, right.minZ, right.maxZ) > FLOAT_NOISE_M
  );
}

export function intersectingPairs(
  records: readonly PlacementRecord[],
): ReadonlySet<string> {
  const boxes = records.map(worldBoxOf);
  const pairs = new Set<string>();
  for (const [index, left] of boxes.entries()) {
    for (const right of boxes.slice(index + 1)) {
      if (boxesIntersect(left, right))
        pairs.add([left.id, right.id].sort().join("|"));
    }
  }
  return pairs;
}

/** No two frames meet in the room that did not meet before, on any pair of walls, and none overlap along a wall
 *  in a shared band that did not (plan AC-J9). */
export function expectNothingNewInsideAnything(
  before: MoveWorld,
  after: MoveWorld,
): void {
  const was = intersectingPairs(before.records);
  const added = [...intersectingPairs(after.records)].filter(
    (pair) => !was.has(pair),
  );
  expect(added, "frames that now intersect in the room").toEqual([]);
  const alongBefore = overlappingFramePairs(before.records);
  const alongAdded = [...overlappingFramePairs(after.records)].filter(
    (pair) => !alongBefore.has(pair),
  );
  expect(alongAdded, "frames that now overlap along a wall").toEqual([]);
}

// ---------------------------------------------------------------------------------------------------------------
// The price and the facts a position decides.

/** Every priced line by placement, and the lines that belong to none, and the total. `undefined` where the sample
 *  price book cannot price the kitchen. */
export function pricesOf(world: MoveWorld) {
  const result = priceDesign({
    deepeningRows: MEASURED_DEEPENING_ROWS,
    availability: NOTHING_DISABLED,
    design: world.design,
    catalog: world.catalog,
    book: SAMPLE_PRICE_BOOK,
    pricingVersion: SAMPLE_PRICE_BOOK.version,
  });
  if (!result.ok) return undefined;
  const { lines, totalMinor } = result.priced;
  return {
    totalMinor,
    cabinet: Object.fromEntries(
      lines.flatMap((line) =>
        line.kind === "cabinet" ? [[line.placementId, line]] : [],
      ),
    ),
    rest: lines.filter((line) => line.kind !== "cabinet"),
  };
}

/** The build, width, height, finish and handle of every body, and every price line, are as they were (AC-J8). The
 *  kitchen must be one the sample price book can price: a comparison skipped for an unpriceable one proves nothing.
 *  A price reads no wall and no position, so what this holds beyond the bodies themselves is the document's settings
 *  (a depth that moved would change it) and every line a body does not own. */
export function expectBodiesAndPricesUnchanged(
  before: MoveWorld,
  after: MoveWorld,
): void {
  for (const placement of before.design.placements) {
    const now = after.design.placements.find(({ id }) => id === placement.id);
    expect(now?.body, placement.id).toEqual(placement.body);
    expect(now?.y0Mm, placement.id).toBe(placement.y0Mm);
  }
  const priced = pricesOf(before);
  expect(
    priced,
    "the kitchen could not be priced, so no price was compared",
  ).toBeDefined();
  expect(pricesOf(after)).toEqual(priced);
}

/** The published flags are what a fresh derivation over the records says (AC-J19). */
export function expectDerivedFactsFresh(after: MoveWorld): void {
  expect(after.recordedColumns).toEqual(
    withCurrentFullHeightMembers(after.recordedColumns, after.records),
  );
  expect(after.columns).toEqual(
    withCurrentFullHeightMembers(after.columns, after.records),
  );
}

/** Whether `world` comes back from a save and a reload with the same document and the same openings. A crafted
 *  frozen entry that holds several regions legitimately collapses on reload (the stored form keeps one interval per
 *  column, `toColumnExtent`), so such a start is no ground for holding a jump to the same round trip. */
export function survivesItsOwnReload(world: MoveWorld): boolean {
  try {
    const loaded = reloadedWorld(world);
    return (
      isEqualAsExpected(loaded.design, world.design) &&
      isEqualAsExpected(byId(loaded.voids), byId(world.voids))
    );
  } catch (error) {
    if (error instanceof InvalidDesignError) return false;
    throw error;
  }
}

/** `toEqual`'s own reading of equality, as a question rather than an assertion. */
function isEqualAsExpected(actual: unknown, expected: unknown): boolean {
  try {
    expect(actual).toEqual(expected);
    return true;
  } catch {
    return false;
  }
}

/** Saving and reloading the result yields the same document and the same openings as the one held in memory
 *  (AC-J7), asserted only where the start survives its own round trip. The frozen map itself is not compared. The
 *  answer says which it was, so a sweep can count the starts it left out and report them. */
export function expectReloadKeepsTheDocumentAndTheOpenings(
  start: MoveWorld,
  after: MoveWorld,
  label: string,
): "checked" | "excluded" {
  if (!survivesItsOwnReload(start)) return "excluded";
  const loaded = reloadedWorld(after);
  expect(loaded.design, `${label}: design`).toEqual(after.design);
  expect(byId(loaded.voids), `${label}: openings`).toEqual(byId(after.voids));
  return "checked";
}

/** What the command itself publishes, before the store reconciles it: the frozen map is already re-merged and its
 *  flags already answered over the new records (ADR 0195 decision 7), and the effect names every body of both columns. */
export function expectEffectIsComplete(
  result: CommandSuccess<ColumnsMovedEffect>,
  after: MoveWorld,
  pair: JumpPair,
): void {
  const { columns, movedPlacementIds } = result.effect;
  expect(
    mergeAdjacentEmptyColumns(columns, after.records),
    "the effect's map is not re-merged",
  ).toBe(columns);
  expect(columns, "the effect's flags are not a fresh derivation").toEqual(
    withCurrentFullHeightMembers(columns, after.records),
  );
  expect([...movedPlacementIds].sort()).toEqual(
    [...pair.selected.ids, ...pair.partner.ids].sort(),
  );
}
